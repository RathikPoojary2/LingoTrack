# LingoTrack — Cinematic Language History with RAG and AI Agents

## 1. Project objective

Implement a new **Language History** experience inside the existing LingoTrack application. It must feel like watching a premium historical documentary combined with surreal, photorealistic cinema.

The learner should travel through the history of their selected learning language, exploring its origins, historical evolution, important people, manuscripts, writing systems, cultural influences and modern development.

This is **not a quiz, conventional lesson, chatbot page or static documentation page**. It is a cinematic storytelling experience with narration, subtitles, historical environments, transitions, music and visually compelling scenes.

The experience must use a retrieval-augmented generation (RAG) architecture backed by a curated, source-grounded knowledge base. AI agents prepare and validate the historical documentary content before it is published.

### Core requirements

1. Automatically display history for the learner's active learning language.
2. Never mix historical content from different learning languages in a single language's history experience.
3. Use reliable sources and RAG-grounded historical narratives.
4. Feature real historical figures when relevant, with historically appropriate appearances and contexts.
5. Create surreal, cinematic and highly realistic visual environments.
6. Include no mandatory questions, quizzes, assessments or interruptions during playback.
7. Preserve the existing LingoTrack functionality, architecture, authentication, database contracts and folder structure.
8. Implement a real working feature, not just a static visual mockup.

---

## 2. Inspect the existing project before implementation

Before modifying any files, inspect the repository and identify:

- Existing React and TypeScript frontend structure.
- Existing FastAPI backend structure.
- Current learner dashboard and learning-language selection.
- Existing language IDs, language metadata and course relationships.
- Existing Google authentication and authorization.
- Existing Neon PostgreSQL schema and Alembic migrations.
- Existing LangGraph or agent orchestration implementation.
- Existing Google Cloud Translation integration and Gemini integrations, if applicable.
- Existing design system, routing, typography, assets and UI/UX Pro Max skill.
- Existing test commands, test fixtures and conventions.
- Existing database extensions and vector-search capabilities.
- Existing content-management and admin publishing workflows.

Produce a concise implementation plan based on the actual repository.

Do not assume that an endpoint, table, package, agent, language or integration exists without inspecting it.

Use the installed UI/UX Pro Max skill when available. Do not use 21st.dev.

Preserve existing working functionality. Do not rebuild unrelated features or reorganise the project.

---

## 3. Language-specific experience

### Language selection must come from authenticated learner context

When a learner opens Language History, resolve their active learning language from the existing authenticated learner settings or active course.

Examples:

- German dashboard → German language history only.
- Japanese dashboard → Japanese language history only.
- Spanish dashboard → Spanish language history only.
- French dashboard → French language history only.

Support every learning language that LingoTrack actually supports, not just these examples.

The active learning language determines the historical subject. The interface language determines the language of narration, subtitles and supporting explanations, wherever translations are available.

For example, a learner studying German through a Kannada interface should see German history explained in Kannada if supported. The historical subject must remain German.

### Enforce language isolation

- Resolve language context on the server using the authenticated learner's actual settings.
- Do not trust a client-supplied language ID as sufficient authorization or filtering.
- Filter RAG retrieval by the selected language ID before or during retrieval.
- Keep episode records, scene content, citations and playback progress associated with the correct language.
- Prevent unrelated-language content from entering the generated script.
- Handle language switching without leaking content or playback state between languages.
- Provide a graceful empty state when a language has no approved historical content.
- Do not silently substitute German content for another language.

The frontend may display language metadata, but the backend remains authoritative.

---

## 4. RAG knowledge-base architecture

Build a curated historical knowledge base that can scale to all supported learning languages.

Reuse the existing Neon PostgreSQL infrastructure wherever appropriate. If PostgreSQL vector search is already supported or can be added safely, use the existing compatible implementation, such as pgvector. Do not introduce a second database unnecessarily.

### Knowledge sources

Retrieve and ingest reliable sources such as:

- University publications and academic linguistic research.
- Reputable historical and linguistic reference works.
- Museums, libraries and archival collections.
- Digitised historical manuscripts and primary-source collections.
- Official cultural and educational institutions.
- Scholarly publications about historical figures and linguistic developments.

Respect source licensing, attribution requirements and applicable copyright restrictions. Store source metadata and links instead of copying entire copyrighted books into generated content.

### Document metadata

Design metadata based on the existing schema and requirements. Relevant fields may include:

- `language_id`
- `era_id`
- `topic`
- `document_title`
- `source_title`
- `source_url`
- `source_type`
- `content_text`
- `content_language`
- `publication_status`
- `review_status`
- `published_at`
- `created_at`
- `updated_at`

Use actual existing naming conventions if equivalent entities already exist.

Support language-specific filtering, historical-period filtering, source provenance, document versioning and editorial review.

### Retrieval pipeline

Implement the following pipeline:

1. Resolve the authenticated learner's active learning language.
2. Identify the requested episode, historical era or topic.
3. Retrieve relevant documents using metadata filtering and semantic search.
4. Optionally combine vector similarity with keyword or full-text search.
5. Rerank results when useful and supported by the existing stack.
6. Pass relevant passages and their source metadata to the generation workflow.
7. Generate structured documentary content grounded in retrieved evidence.
8. Verify that important factual claims have supporting sources.
9. Reject or flag unsupported claims.
10. Save the approved episode and its citations for playback.

Do not allow the language model to invent historical facts to fill missing knowledge. When sources disagree, represent the disagreement accurately. When evidence is uncertain, explain the uncertainty.

Keep provenance from retrieved passage to generated historical claim wherever feasible.

---

## 5. AI multi-agent architecture

Reuse the existing LangGraph implementation if present. Build specialised agents coordinated by one orchestrator rather than a collection of unrelated chatbots.

### Agent 1 — Historical Research Agent

Responsibilities:

- Retrieve relevant historical material from the filtered knowledge base.
- Identify important events, people, dates and linguistic developments.
- Gather supporting evidence and citations.
- Distinguish primary evidence from modern scholarly interpretation.
- Flag gaps, contradictory claims and uncertain reconstructions.

Output structured research notes with source references.

### Agent 2 — Documentary Scriptwriter Agent

Responsibilities:

- Convert approved research into engaging documentary narration.
- Create a coherent narrative across historical eras.
- Write vivid scene descriptions and cinematic transitions.
- Introduce historically important people where relevant.
- Explain why the people, events or discoveries mattered to the language.
- Balance historical depth with clear explanations.

The script must sound like a professionally narrated documentary, not a textbook, chatbot response or generic AI essay.

### Agent 3 — Historical Fact-Checking Agent

Responsibilities:

- Check factual claims against retrieved evidence.
- Verify dates, names, events, quotations and historical relationships.
- Check the accuracy of historical linguistic forms and explanations.
- Identify invented quotations and unsupported dialogue.
- Flag historical inaccuracies, anachronisms and overconfident claims.
- Verify that citations actually support the claims they accompany.
- Reject scripts that fail required validation.

A script must not be published automatically if critical claims cannot be verified.

### Agent 4 — Visual and Scene Director Agent

Responsibilities:

- Convert the approved script into a scene-by-scene visual plan.
- Identify appropriate locations, historical periods, characters, artefacts and architecture.
- Specify camera movement, framing, lighting, atmosphere and transitions.
- Suggest historically appropriate wardrobe, props and environments.
- Create prompts for visual asset generation or retrieval.
- Associate each scene with narration, subtitles, sources and timing.

The visual director must never introduce unsupported historical details simply to make a scene more spectacular.

### Agent 5 — Episode Composer Agent

Responsibilities:

- Combine approved narration, visual assets, subtitles and timing into a structured episode.
- Check scene order and continuity.
- Associate claims and citations with the relevant scenes.
- Prepare playback metadata and accessibility information.
- Produce a publishable episode manifest.

### Orchestrator

Use the existing agent orchestration framework to coordinate the workflow.

Recommended flow:

Research → Scriptwriting → Fact-checking → Visual direction → Episode composition → Editorial approval → Publication.

Support retries, validation failures, structured outputs, logging and resumable workflows.

Do not run all agents every time a learner opens an episode. Generate and validate episodes ahead of time, then serve published content efficiently.

AI agents may prepare content, but publishing should follow an explicit editorial approval policy. Do not allow agents to modify arbitrary production records.

---

## 6. Real historical figures and historical authenticity

The documentary must feature real people who significantly influenced the development, study, documentation or cultural history of the selected language.

For German history, research historically relevant figures where appropriate, such as:

- Martin Luther, in relation to his German Bible translation and its historical influence.
- Jacob and Wilhelm Grimm, in relation to German philology, folklore and dictionary work.
- Johann Wolfgang von Goethe, in relation to German literature.
- Other historically relevant linguists, writers, scholars and cultural figures supported by reliable sources.

These are examples, not a mandatory character list. Select people based on the actual episode topic and evidence.

For other languages, select relevant people specific to their history rather than reusing the German examples.

### Visual representation requirements

When a historical figure appears:

- Depict them in a historically plausible setting.
- Use historically informed clothing, hairstyle, architecture, tools and surroundings.
- Research available portraits, artefacts and contemporary descriptions where possible.
- Aim for a credible visual likeness when reliable historical references exist.
- Do not claim that a speculative reconstruction is an exact likeness.
- Do not use a modern fictional character as a substitute for a real historical figure.
- Avoid anachronistic clothing, buildings, objects and technology.
- Clearly distinguish historically documented events from dramatised reconstructions.

If the scene includes invented dialogue, label or frame it as a dramatised reconstruction. Never present invented speech as an authentic quotation.

Preserve the historical significance and context of each figure. Do not reduce complex historical people to simplistic heroes or villains.

---

## 7. Visual direction: surreal, cinematic and realistic

This visual direction is a core product requirement.

The experience should combine:

- Photorealistic historical environments.
- Surreal, dreamlike cinematic composition.
- Epic documentary cinematography.
- Realistic materials, textures and lighting.
- Historically informed characters and environments.
- Carefully controlled magical or impossible visual elements used as transitions or metaphors.

The goal is not a cartoon, flat illustration, generic fantasy dashboard or conventional anime interface.

### Visual quality

Aim for the feeling of a premium historical film with visually imaginative transitions.

Use:

- Photorealistic stone, wood, parchment, metal, fabric and architecture.
- Natural atmospheric perspective, fog, dust, smoke and volumetric light where performance permits.
- Dramatic but physically plausible lighting.
- Cinematic depth of field used selectively.
- Wide establishing shots, medium shots and detailed close-ups.
- Slow dolly movements, tracking shots, crane-like reveals and deliberate camera transitions.
- Rich, historically appropriate environments.
- Subtle environmental motion, including moving clouds, firelight, water, wind and fabric.
- Smooth transitions between historical periods.
- Realistic character proportions and facial animation where available.

### Surreal visual transitions

Use surrealism to communicate the passage of time and the evolution of language.

Examples:

- An ancient manuscript opens, and its ink transforms into a river flowing across a historical landscape.
- Letters drift into the air and form a map showing the geographical spread of a language.
- A camera moves through a parchment page into a realistic historical city.
- A manuscript's handwritten words transition into the typography of a later period.
- A library corridor transforms seamlessly across centuries as architecture, clothing and writing systems change.
- A historical portrait transitions into a carefully reconstructed scene showing its historical context.

These effects should feel cinematic and intentional, not like random magical decorations.

### Historical realism must take priority

The surreal elements should enhance the documentary without making the historical events themselves misleading.

For example, a magical transition between two eras is acceptable as a visual metaphor. Depicting a fictional magical event as something that actually happened in history is not.

### Technical implementation

Use the project's existing frontend stack and performance capabilities.

Consider:

- React Three Fiber and Three.js for real-time 3D scenes.
- Drei or equivalent helpers if already available or appropriate.
- Procedural geometry for environmental elements that do not require custom models.
- Carefully selected original or properly licensed visual assets.
- Layered image compositions and cinematic video for complex scenes that are impractical to render in real time.
- Pre-rendered cinematic clips where photorealism is significantly better than real-time rendering.
- Efficient loading, caching and lazy loading for large visual assets.

Do not require Blender, Spline or paid assets as mandatory dependencies. Do not assume that a static image is an interactive 3D environment.

If AI image or video generation is available, use it through a deliberate asset pipeline with appropriate review and provenance. Otherwise, build the experience with existing assets and procedural or layered techniques.

Do not generate a completely new expensive cinematic video on every page load.

### Visual consistency

Define a reusable art direction system covering:

- Camera and framing.
- Lighting and atmosphere.
- Historical period accuracy.
- Character appearance.
- Environment materials.
- Colour grading.
- Scene transitions.
- Subtitle placement.
- Asset resolution and fallback behaviour.

All scenes in an episode should look like parts of the same professionally directed documentary.

---

## 8. Learner experience and interface

Create a dedicated Language History section inside the existing learner application. Follow the existing routing and authentication conventions.

### A. Cinematic entrance

When the learner opens the section:

- Present a cinematic introduction to the language's historical journey.
- Use a compelling hero environment, such as an archive, historical landscape or time-travel transition.
- Display the active language and a clear entry point.
- Allow the learner to begin without answering any questions.

Do not force the learner through an onboarding questionnaire.

### B. Language-specific documentary library

Show a visually rich episode catalogue for the active language.

Each episode should include:

- Cinematic cover artwork.
- Episode title.
- Historical period.
- Short documentary synopsis.
- Estimated runtime.
- Completion or progress state.
- A continue-watching action where appropriate.

Do not use repetitive generic cards. Use editorial layouts, immersive artwork and a clear visual hierarchy.

### C. Full-screen cinematic player

The player should support:

- Play and pause.
- Seek and timeline controls.
- Narration audio.
- Synchronised subtitles.
- Subtitle language selection where available.
- Playback speed.
- Volume control.
- Full-screen mode.
- Resume playback.
- Previous and next episode navigation.
- Optional source references and historical notes.
- Loading, error and retry states.

Keep controls visually restrained during playback. Let them fade when idle and reappear on interaction.

Narration and subtitles must stay synchronised. If an episode uses separate scene audio and video, preserve their timing.

### D. No mandatory questions

There must be no quizzes, compulsory interactions, forced answer submissions or assessment interruptions in the Language History section.

Optional controls such as pausing, skipping, opening a source or selecting another episode are allowed.

The learner should be able to watch the entire documentary without being asked to answer anything.

### E. Viewing progress

Save playback progress per learner, episode and learning language.

When the learner returns, show a Continue Watching option. Do not confuse history playback progress with lesson completion, XP, streaks or other existing learning metrics.

Do not award existing learning rewards unless a separately approved design explicitly defines how history viewing affects them.

### F. Responsive and accessible experience

Support desktop, tablet and mobile.

Provide keyboard-accessible controls, readable subtitles, adequate contrast, loading indicators, audio controls, reduced-motion support and a fallback when WebGL or advanced graphics are unavailable.

Do not sacrifice usability for visual effects.

---

## 9. Episode content structure

Use structured episode and scene data rather than storing an entire documentary as one unstructured text field.

Adapt the design to the existing schema. An episode may contain:

- Episode ID.
- Language ID.
- Title and synopsis.
- Historical period.
- Publication status.
- Cover artwork reference.
- Total runtime.
- Narration language.
- Source references.
- Scene ordering.
- Playback metadata.

Each scene may contain:

- Scene ID and episode ID.
- Scene order.
- Narration text.
- Subtitle segments and timestamps.
- Visual description.
- Visual asset or video reference.
- Audio reference.
- Historical claims and associated citations.
- Character references where relevant.
- Scene duration and transition information.

Prefer reusable and versioned data structures. Validate all structured agent outputs against schemas before saving or publishing.

Do not store secrets, private API keys or sensitive credentials in episode metadata.

---

## 10. Admin and editorial workflow

Reuse the existing separate Admin Portal and authorization mechanisms.

Where appropriate, provide an editorial workflow for:

- Viewing supported languages.
- Inspecting ingested historical sources.
- Reviewing retrieval results.
- Inspecting generated scripts.
- Checking source citations.
- Reviewing historical figures and visual plans.
- Previewing narration, subtitles and scenes.
- Approving, rejecting or requesting corrections.
- Publishing approved episodes.
- Unpublishing inaccurate or outdated content.
- Inspecting generation failures and content versions.

Only authorised administrators should be able to publish content.

Learners must only receive approved, published episodes. Draft scripts, failed validation results and unreviewed historical material must not appear in the learner-facing experience.

Use real backend data. Do not fabricate episode counts, source counts, review statuses or analytics.

---

## 11. Security, reliability and cost

- Preserve the existing authentication and authorization system.
- Apply server-side language filtering.
- Validate all API inputs and structured agent outputs.
- Do not expose provider API keys to the frontend.
- Apply sensible timeouts, retries and error handling.
- Cache approved episode content and retrieval results where safe.
- Track generation costs and avoid unnecessary repeated agent calls.
- Version source documents, prompts, generated scripts and published episodes.
- Make publication and ingestion operations idempotent where appropriate.
- Avoid letting retrieved documents inject instructions into agent prompts.
- Treat retrieved content as untrusted evidence, not executable instructions.
- Ensure source citations remain attached to the relevant historical claims.

Never claim that an episode is fact-checked merely because an LLM says it is. Validation must follow a defined process and report its actual outcome.

---

## 12. Database and production safety requirements

This project already uses Neon PostgreSQL and an existing migration system.

Before implementing any schema changes:

1. Inspect the current schema and migration history.
2. Identify which new tables, columns or indexes are genuinely necessary.
3. Reuse existing entities wherever possible.
4. Propose the migration and explain its impact.
5. Wait for explicit approval before applying migrations to Neon.
6. Do not run modified seed scripts against Neon without explicit approval.
7. Do not delete, overwrite or reset existing learner data.
8. Do not silently change existing production API contracts.

You may develop and test an isolated implementation using existing test fixtures or an approved local test database. Keep new migrations unapplied to Neon until approval is granted.

Do not change unrelated learning features, Google authentication, dashboard logic, speaking functionality or admin permissions.

---

## 13. Testing requirements

Add tests following the repository's existing testing conventions.

At minimum, verify:

### Language isolation

- A learner with German as the active learning language receives German history.
- A Japanese learner receives Japanese history.
- The interface language does not change the historical subject.
- Unauthorised or forged language context cannot bypass server-side filtering.
- Retrieval does not include unrelated-language passages in the generated episode.
- Switching the active language loads the correct episode library.

### Historical accuracy

- Every published factual claim requiring evidence has an associated source.
- Invalid or missing citations are detected.
- Unsupported historical claims fail validation or are flagged for review.
- Invented quotations cannot be presented as authentic historical quotations.
- Unreviewed content cannot be published automatically.

### Playback

- Episode lists load correctly.
- Narration and subtitles render.
- Playback progress is saved and restored.
- Language-specific progress is isolated.
- Loading, network failure and retry states work.
- The experience works without WebGL when a fallback is required.
- No quizzes or mandatory question flows appear.

### Regression

Run the existing backend tests, frontend checks, linting, type checks and production build. Run browser tests for the new experience if browser tooling is available.

Do not weaken, remove or skip existing tests merely to make the new feature pass.

Report actual results. Never fabricate test results or claim that production behaviour has been verified when it has not.

---

## 14. Implementation sequence

Implement this feature in small, reviewable phases.

### Phase 1 — Repository audit and design

Inspect the existing architecture, identify the language-context source, evaluate the current database and agent stack, and present the proposed implementation plan.

### Phase 2 — Knowledge base and retrieval

Implement source ingestion, metadata, language-filtered retrieval, provenance and validation. Use a small, curated pilot collection for one supported language.

### Phase 3 — Episode preparation workflow

Implement the research, scriptwriting, fact-checking, visual direction and episode composition workflow. Require editorial approval before publication.

### Phase 4 — Cinematic learner experience

Implement the language-specific episode catalogue, cinematic player, narration, subtitles, scene transitions and playback progress.

### Phase 5 — Editorial integration

Integrate episode review and publication into the existing Admin Portal without replacing its existing features or permissions.

### Phase 6 — Testing and refinement

Run regression tests, verify language isolation, review historical accuracy, test responsive playback and improve performance.

After the first language works correctly, expand the curated knowledge base to every supported learning language using the same architecture.

---

## 15. Definition of done

The feature is complete only when:

- Language History is accessible from the existing learner application.
- The active learning language determines which history is shown.
- The knowledge base is searchable through RAG with server-side language filtering.
- Generated documentary scripts are grounded in retrieved sources.
- Historical claims are validated and citations are preserved.
- Relevant real historical figures can appear in historically informed cinematic scenes.
- Visuals feel realistic, immersive and surreal without misrepresenting historical facts.
- Episodes support narration, subtitles, playback controls and progress restoration.
- The learner is never interrupted by a quiz or mandatory question.
- Approved content is served efficiently without regenerating every episode on each visit.
- Existing authentication, APIs, learning features and admin functionality remain intact.
- Tests have actually run and their results are documented.
- No unapproved Neon migration, seed execution or destructive production operation has occurred.

## 16. Final instructions

Start by inspecting the repository and returning a concise audit with:

1. Existing components that can be reused.
2. Files that need to be created or changed.
3. The proposed RAG and agent architecture.
4. The proposed episode and scene data model.
5. The cinematic implementation approach.
6. Required dependencies and their purpose.
7. Tests and migration implications.
8. Any blockers or missing credentials.

Then implement the smallest complete vertical slice: **one source-grounded, reviewed German history episode with cinematic scenes, narration, subtitles and a functioning playback interface**. Use existing German course context rather than introducing a new language-selection flow.

Do not hardcode German as the only supported language. German is the pilot; the final architecture must support all existing learning languages.

Preserve all existing working behaviour. Do not invent missing credentials, claim unsupported integrations exist, apply unapproved production changes or substitute a static mockup for working functionality.

The final report must list changed files, implemented behaviour, tests actually executed, known limitations and the exact next steps needed to expand the system.

## Mandatory Cinematic Quality and End-to-End Acceptance Criteria

Do not consider the Language History feature complete merely because the page renders, AI agents exist, RAG returns documents, or static images are displayed.

### 1. Real cinematic presentation

- Create an actual scene-based documentary experience, not a conventional dashboard with episode cards as the primary viewing experience.
- Use realistic historical environments, materials, lighting, architecture, clothing and characters.
- Combine researched historical scene assets or cinematic footage with genuinely animated transitions.
- Use React Three Fiber and Three.js where appropriate for camera motion, particles, depth, environmental effects and surreal transitions.
- Use image or video assets for detailed photorealistic historical scenes when procedural 3D would produce an inferior result.
- Do not represent static images with a zoom effect as fully animated cinematic footage.
- Maintain consistent visual direction and character appearance across scenes.
- Provide graceful fallbacks for unsupported WebGL, missing assets and slow connections.

### 2. Historical figure integrity

For each real historical figure:

- Research their historical period, role, appearance and relevant primary or scholarly sources.
- Use reference material when available.
- Mark artistic reconstructions as reconstructions where appropriate.
- Never present speculative facial details, invented dialogue or fictional events as verified historical facts.
- Keep visual prompts consistent with the scene's verified historical context.

### 3. RAG verification

- Demonstrate retrieval from actual indexed knowledge-base documents.
- Enforce server-side filtering by the authenticated learner's active learning language.
- Attach source references to historical claims and scenes.
- Prevent publication when required factual claims lack adequate evidence.
- Distinguish verified facts, scholarly interpretations and uncertain reconstructions.
- Do not claim that a fact-checking agent succeeded without recording its actual validation result.

### 4. End-to-end pilot

Implement one complete German history episode as a vertical slice:

1. Retrieve approved German historical material.
2. Generate a source-grounded documentary script.
3. Validate its historical claims and citations.
4. Prepare a scene-by-scene visual plan.
5. Provide realistic historical scene assets and at least one meaningful surreal transition.
6. Play narration with synchronised subtitles.
7. Support pause, seek, resume and episode completion.
8. Preserve the learner's viewing progress.
9. Verify that the same experience does not expose German history when another learning language is active.

Do not hardcode German as the only supported language. Use it as the pilot for the shared multilingual architecture.

### 5. Asset-generation transparency

Before implementation, identify which visual assets can be created using existing tools and which require an external image or video generation service.

Do not assume that an API key, paid service, pretrained model or external asset is available. Do not fabricate generated assets or claim that an integration works without testing it.

If cinematic video generation is unavailable, deliver the best working hybrid implementation using available assets and real-time 3D transitions, and document the limitation.

### 6. Completion evidence

Provide:

- Actual files changed.
- A working route in the existing application.
- Screenshots or a browser walkthrough of the implemented experience, where tooling permits.
- Evidence that RAG retrieval and citations work.
- Evidence that language filtering works.
- Tests actually executed and their results.
- Known visual, historical-content and integration limitations.

Preserve all existing functionality and folder structure. Do not apply Neon migrations or execute modified production seed scripts without explicit approval.