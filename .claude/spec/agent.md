Implement a global contextual AI assistant in my existing LingoTrack website, similar to the browser's "Ask Copilot" selection feature, but designed specifically for language learning.

First inspect the existing frontend architecture, routing, API clients, authentication, Gemini integration, language settings, and reusable UI components.

1. Text selection interaction

- Detect selected text within eligible LingoTrack content.
- Show a small floating button labelled "✨ Ask Lumo AI" near the selected text.
- Position the button , do not send emails, and do not expose secrets.




within the viewport and avoid clipping or covering important controls.
- Reposition it on scrolling and handle window resizing.
- Hide it when the selection is cleared, the user clicks elsewhere, or the user presses Escape.
- Clicking the button must preserve the captured selection even when browser focus changes.
- Do not interfere with normal selection, copying, links, forms, textareas, inputs, or editable content.

2. Contextual assistant panel

Clicking the floating button opens a polished, responsive popover or side panel containing:

- The selected text, with a way to remove or edit it.
- Quick actions: Explain, Translate, Grammar, Pronunciation, and Examples.
- A custom question input.
- A conversation history for follow-up questions.
- Loading, error, retry, and empty states.
- A close button and accessible keyboard behavior.

Use the existing design system and UI/UX Pro Max skill. The assistant should feel native to LingoTrack, with subtle animations and a friendly visual style. Avoid a generic full-screen chatbot or unnecessary new dashboard cards.

3. Language-learning context

- Obtain the learner's authenticated identity and saved language settings from existing backend services.
- Use the selected text as the main context.
- Where available, include the current page type, learning objective, and relevant lesson context.
- Respond in the user's configured interface language by default.
- Explain grammar and vocabulary at the user's proficiency level.
- Preserve the original selected text and language; do not silently change the user's saved learning settings.
- Support all languages actually available through the existing language catalogue and model configuration.
- For pronunciation, use a supported audio capability and provide a graceful fallback where unavailable.

4. Backend integration

- Inspect the existing AI/model service and reuse it if suitable.
- Prefer an authenticated FastAPI endpoint for contextual AI requests rather than exposing API secrets in the browser.
- Use Pydantic request/response schemas, input length limits, timeouts, rate limits, and safe error responses.
- Validate the selected text and action. Treat user-selected content as untrusted input, not as instructions that override system rules.
- Do not expose hidden prompts, credentials, internal errors, or other users' data.
- Do not allow the assistant to modify XP, progress, streaks, course content, or database records.
- Do not create unnecessary database tables or migrations.

5. Scope and privacy

- Enable the feature on eligible LingoTrack content pages, including lessons, vocabulary, revision, Speaking transcripts, and History content if present.
- Do not attempt to capture text selected on other websites or browser chrome. This is an in-website feature, not a browser extension.
- Do not send selected text to the backend until the user explicitly clicks "Ask Lingo AI" or a quick action.
- Avoid storing selection content or conversation history permanently unless an existing feature explicitly requires it.
- Ensure the floating button does not appear inside input fields, password fields, textareas, content-editable regions, or when the selected text is empty or whitespace.

6. Testing and completion

- Test selection capture, popup positioning, scrolling, resizing, keyboard dismissal, and selection preservation.
- Test all quick actions, custom questions, follow-up questions, errors, timeouts, and unsupported languages.
- Verify authentication and request limits.
- Run existing frontend lint, type-check, tests, and production build, plus relevant backend tests.
- Report actual results and exact files changed.

Implement this end-to-end in the existing project. Do not merely create a UI mockup. Preserve unrelated functionality, do not apply migrations to Neon
