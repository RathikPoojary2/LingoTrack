from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_onboarded_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.assistant import AssistantOut, AssistantRequest
from app.services import assistant
from app.services.assistant import get_assistant_llm
from app.services.speaking_feedback import FeedbackLLM

# Lumo AI: answers questions about text the learner selected on a LingoTrack page. It only reads the request and the learner's own
# saved language settings, writes nothing, and the model key never leaves the server. Without a Gemini key it answers 503 and every
# other feature is unaffected.
router = APIRouter(prefix="/assistant", tags=["assistant"])


@router.post("/ask", response_model=AssistantOut, summary="Explain, translate, break down or practise a piece of selected text")
def ask(
    body: AssistantRequest,
    user: User = Depends(get_onboarded_user),
    db: Session = Depends(get_db),
    llm: FeedbackLLM | None = Depends(get_assistant_llm),
):
    return assistant.ask(db, user, body, llm)
