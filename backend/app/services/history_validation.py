"""Deterministic fact-check gate for generated documentary scripts.

This is the gate that decides whether an episode may go to editorial review. It does not trust a model's opinion: it
checks, in code, that every evidenced claim cites a retrieved passage of the right language, that the numbers and names in
the claim and narration appear in the cited text, and that quotations are verbatim. The outcome is recorded as data
(`ValidationResult`) and stored with the episode. An optional LLM review adds issues but can never remove one.
"""
from dataclasses import asdict, dataclass, field

from app.schemas.history import EVIDENCED_KINDS, LlmReview, Script
from app.services.history_retrieval import Passage
from app.services.history_text import normalise, numbers_in, proper_names_in, quoted_segments

CRITICAL, WARNING = "critical", "warning"
VALIDATOR_VERSION = "history-validator-1"


@dataclass
class Issue:
    code: str
    severity: str
    scene: int | None
    message: str


@dataclass
class ValidationResult:
    validator: str = VALIDATOR_VERSION
    passed: bool = False
    issues: list[Issue] = field(default_factory=list)
    checks: dict[str, bool] = field(default_factory=dict)
    llm_review: dict = field(default_factory=lambda: {"ran": False})

    @property
    def critical(self) -> list[Issue]:
        return [i for i in self.issues if i.severity == CRITICAL]

    def to_json(self) -> dict:
        return asdict(self)


def _anchor_misses(text: str, evidence: str) -> tuple[set[str], set[str]]:
    haystack = normalise(evidence)
    missing_numbers = {n for n in numbers_in(text) if n.casefold() not in haystack}
    missing_names = {n for n in proper_names_in(text) if n not in haystack}
    return missing_numbers, missing_names


def validate_script(script: Script, passages: dict[str, Passage], language_code: str) -> ValidationResult:
    """`passages` maps the short reference the script used (e.g. "S1") to the retrieved passage."""
    result = ValidationResult()

    def add(code: str, severity: str, scene: int | None, message: str) -> None:
        result.issues.append(Issue(code, severity, scene, message))

    wrong_language = [ref for ref, p in passages.items() if p.language_code != language_code]
    result.checks["language_isolation"] = not wrong_language
    for ref in wrong_language:
        add("wrong_language_passage", CRITICAL, None, f"Passage {ref} belongs to another learning language.")

    has_evidenced_claim = False
    all_cited_ok = True
    for index, scene in enumerate(script.scenes):
        scene_refs: set[str] = set()
        for claim in scene.claims:
            unknown = [r for r in claim.refs if r not in passages]
            if unknown:
                all_cited_ok = False
                add("unknown_citation", CRITICAL, index, f"Claim cites unknown source(s) {unknown}: '{claim.text[:80]}'")
            refs = [r for r in claim.refs if r in passages]
            scene_refs.update(refs)
            evidence = " ".join(passages[r].text for r in refs)

            if claim.kind in EVIDENCED_KINDS:
                has_evidenced_claim = True
                if not refs:
                    all_cited_ok = False
                    add("missing_citation", CRITICAL, index, f"{claim.kind} claim has no citation: '{claim.text[:80]}'")
                    continue
                missing_numbers, missing_names = _anchor_misses(claim.text, evidence)
                if missing_numbers or missing_names:
                    all_cited_ok = False
                    add(
                        "ungrounded_claim", CRITICAL, index,
                        f"Claim contains {sorted(missing_numbers | missing_names)} not found in its cited passage(s): "
                        f"'{claim.text[:80]}'",
                    )
                if claim.kind == "quotation" and normalise(claim.text).strip("\"'“”") not in normalise(evidence):
                    add("invented_quotation", CRITICAL, index, f"Quotation is not verbatim in its source: '{claim.text[:80]}'")
            elif claim.kind == "reconstruction" and not scene.dramatised:
                add("unlabelled_reconstruction", CRITICAL, index, "A reconstruction claim needs the scene marked dramatised.")

        scene_evidence = " ".join(passages[r].text for r in scene_refs)
        for quote in quoted_segments(scene.narration):
            if normalise(quote) not in normalise(scene_evidence) and not scene.dramatised:
                add("unsupported_quotation", CRITICAL, index, f"Narration quotes '{quote[:60]}' which no cited source contains.")
        missing_numbers, missing_names = _anchor_misses(scene.narration, scene_evidence + " " + script.title)
        if missing_numbers:
            add("ungrounded_number", CRITICAL, index, f"Narration states {sorted(missing_numbers)} not found in the scene's sources.")
        if missing_names:
            add("ungrounded_name", WARNING, index, f"Narration names {sorted(missing_names)} not found in the scene's sources.")
        if not any(c.kind in EVIDENCED_KINDS for c in scene.claims) and not scene.dramatised:
            add("scene_without_evidence", WARNING, index, "Scene carries no evidenced claim.")

    result.checks["has_evidenced_claims"] = has_evidenced_claim
    if not has_evidenced_claim:
        add("no_evidence", CRITICAL, None, "The script contains no evidenced claim at all.")
    result.checks["citations_resolve_and_ground"] = all_cited_ok
    result.checks["quotations_verbatim"] = not any(
        i.code in ("invented_quotation", "unsupported_quotation") for i in result.issues
    )
    result.passed = not result.critical
    return result


def apply_llm_review(result: ValidationResult, review: LlmReview | None, error: str | None = None) -> None:
    """Record the model reviewer's outcome. It can add critical issues; it can never clear one."""
    if review is None:
        result.llm_review = {"ran": False, "error": error or "not run"}
        return
    unsupported = [v for v in review.verdicts if not v.supported]
    result.llm_review = {
        "ran": True,
        "claims_reviewed": len(review.verdicts),
        "unsupported": [v.model_dump() for v in unsupported],
    }
    for verdict in unsupported:
        result.issues.append(
            Issue("llm_unsupported_claim", CRITICAL, verdict.scene, f"Reviewer: not supported: '{verdict.claim[:80]}' {verdict.note}")
        )
    result.passed = not result.critical
