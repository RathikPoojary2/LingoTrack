Upgrade the existing Speaking section of my LingoTrack language-learning application into a fully interactive multilingual AI conversation experience.

Important: Inspect the existing frontend, FastAPI backend, language catalogue, Gemini Live integration, speaking session lifecycle, and project instructions before making changes. Reuse the existing architecture. Do not build a separate speaking application.

1. Multilingual conversation selector

Add a clear language selector at the beginning of the Speaking experience.

- Populate the selector from the existing language catalogue/API rather than hardcoding a separate list.
- Include every Indian and foreign language that LingoTrack supports.
- Examples may include Kannada, Hindi, Tamil, Telugu, English, German, French, Spanish, Italian, and Japanese, but the actual catalogue is the source of truth.
- Display each language's native name and English name where available. Examples: ಕನ್ನಡ — Kannada, हिन्दी — Hindi, தமிழ் — Tamil, Deutsch — German, 日本語 — Japanese.
- Show a suitable script and flag or language icon where appropriate. Do not use national flags as the only language identifier.
- Allow the learner to change the speaking language before starting a session.
- Clearly distinguish the speaking conversation language from the learner's interface language and saved learning language.
- Do not silently change onboarding settings or the user's saved learning language when they select a speaking language.

2. The AI must actually speak the selected language

This is the most important requirement.

When a learner selects a language, the AI must:

- Understand spoken input in that language.
- Respond in that same language by default.
- Use the appropriate writing system in the transcript.
- Keep the conversation natural and interactive rather than replying with unrelated translations.
- Adjust vocabulary and sentence complexity to the learner's proficiency level.
- Stay in the selected language unless the learner explicitly requests a translation, explanation, or language switch.
- Give corrections and explanations in the user's configured interface language when appropriate.
- Avoid randomly switching to English when the selected language is Kannada, Hindi, Tamil, Telugu, German, French, Spanish, Italian, Japanese, or another supported language.

Update the Gemini Live session instructions and language configuration accordingly. Do not assume that changing a dropdown alone changes speech recognition or generated audio.

Verify the actual capabilities of the configured model for each language, including input recognition, text responses, and audio output. If a language is not fully supported for one of these capabilities, explain the limitation in the UI and provide the best supported fallback. Never falsely claim that a language has been tested or supported.

3. Interactive speaking interface

Improve the existing Speaking UI with:

- A language selection screen.
- A conversation scenario selector, such as daily conversation, introducing yourself, travel, shopping, workplace, and interview practice.
- A difficulty selector using the existing proficiency levels where possible.
- A microphone button with clear listening, processing, and speaking states.
- Live conversation transcripts with separate learner and AI messages.
- AI speaking indicators or a subtle animated tutor character.
- Start, pause, resume, and end-session controls that correctly manage the audio connection.
- A clear microphone-permission error and reconnect option.
- A language-switch control with confirmation if switching requires restarting the session.
- A responsive interface for desktop and mobile.

Use the existing design system and installed UI/UX Pro Max skill. Keep the interface immersive, polished, and playful, with subtle 3D elements if the current project supports them. Do not introduce 21st.dev or require Blender, paid assets, or a separate 3D design tool.

4. Speaking feedback

At the end of a session, show a summary containing:

- Conversation duration.
- Number of learner turns.
- Useful words and phrases from the conversation.
- Grammar or vocabulary corrections.
- Suggested improved sentences.
- A short next-practice recommendation.

Provide pronunciation scoring only if the current speech pipeline supports a reliable assessment. Do not invent pronunciation scores based only on a transcript.

Persist session history only using the existing authenticated user and appropriate backend services. Do not allow the model to directly modify XP, streaks, lesson completion, or other protected progress data.

5. Backend and security

- Preserve the existing FastAPI and Gemini Live architecture wherever possible.
- Inspect how Gemini credentials and live sessions are currently managed.
- Never expose server-only API keys in frontend code or logs.
- Use the provider's supported secure session/token mechanism if browser-based live audio requires it.
- Validate the selected language against the server-side language catalogue and supported model capabilities.
- Ensure a user can only access their own speaking sessions and history.
- Add appropriate timeouts, connection cleanup, error handling, and rate limits.
- Do not create unnecessary database tables or migrations. If a schema change is essential, explain it and wait for approval before applying any migration to Neon.
- Do not break the existing Speaking functionality while implementing these changes.

6. Testing requirements

Add or update tests for:

- Every language returned by the actual catalogue.
- Correct language instructions sent to the live session.
- Session creation and language switching.
- Unsupported-language behavior.
- Microphone denial, disconnects, timeouts, and reconnection.
- Transcript language handling and session cleanup.
- Authentication and speaking-history ownership.
- Regression coverage for the existing Speaking feature.

Use mocked model/audio services in automated tests. Do not make tests depend on live Gemini calls or claim that audio output works for a language without a real capability check.

Run the existing backend and frontend tests, type-check, lint, and production build. Report the actual results.

7. Implementation process

First inspect the existing implementation and identify the files and components that need to change. Then implement the feature end-to-end, including frontend and backend changes where necessary.

Do not stop after creating a plan or UI mockup. Complete the implementation, test it, and provide a final report listing changed files, language capabilities verified, limitations, and test results.

Preserve all unrelated LingoTrack features, including lessons, practice, revision, vocabulary, achievements, the Email Agent, and existing database objects. History Adventure must remain absent from the learner-facing frontend.