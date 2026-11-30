LingoTrack Speaking Adventure — Complete Implementation Specification

1. Objective

Redesign and enhance the existing LingoTrack Speaking section into an immersive 3D-inspired fantasy adventure language-speaking experience.

The experience must support TWO conversation modes:

1. Free Conversation — open-ended, natural, real-time conversations with an AI character.
2. Guided Quests — structured, goal-based speaking scenarios where the learner completes missions through natural conversation.

This is an enhancement of the existing LingoTrack application, NOT a new application.

The existing Gemini Live integration and FastAPI backend must be reused and preserved.

Do not replace existing functionality merely to make the new UI easier to implement.

2. Mandatory first step: Inspect the existing repository

Before editing any files, inspect the complete relevant project structure.

Identify:

- React frontend structure and routing.
- Existing Speaking page and components.
- Existing audio recording and streaming implementation.
- Existing Gemini Live integration.
- Existing Gemini authentication/token mechanism.
- Existing voice configuration and model selection.
- Existing transcript handling.
- Existing FastAPI speaking endpoints and schemas.
- Existing database models and migrations.
- Existing learner language and proficiency settings.
- Existing XP, streak, achievement and progress services.
- Existing exercise and revision services.
- Existing global design system, theme and component conventions.
- Existing test suites.

Search for relevant symbols, files and implementations rather than assuming names or locations.

Produce a concise implementation map before coding.

Important: If an existing feature already provides a required capability, extend and reuse it instead of implementing a duplicate.

3. Non-negotiable preservation rules

1. Do not remove or replace the existing Gemini Live integration.
2. Do not introduce a second authentication system.
3. Do not introduce another language-selection system.
4. Do not introduce a duplicate XP or progress system.
5. Do not break existing lessons, onboarding, dashboard, revision, vocabulary, achievements or settings.
6. Do not change unrelated application pages.
7. Do not expose Gemini API keys or other secrets in frontend code.
8. Do not use fake conversation data in production.
9. Do not claim pronunciation accuracy without actual audio-analysis evidence.
10. Do not use browser speech synthesis or recognition as a silent replacement for Gemini Live.
11. Do not create database migrations until the existing schema and requirements have been audited. If new persistent storage is necessary, first present the proposed migration and wait for approval.
12. Do not apply migrations or write to the production Neon database.
13. Do not send emails or activate external services.
14. Do not introduce paid assets, paid services, 21st.dev or Blender dependencies.
15. Do not remove existing backend features that are not currently visible in the frontend.

Preserve current functionality and add the Speaking Adventure experience incrementally.

4. Product experience

Create a fantasy adventure-themed Speaking section.

The interface should feel like a polished modern 3D adventure game while remaining a usable language-learning application.

Visual direction:

- Magical fantasy world.
- Floating islands and interconnected locations.
- Colorful environments.
- Soft atmospheric lighting.
- Glowing quest markers.
- Beautiful character illustrations.
- Layered cards and depth.
- Smooth transitions.
- Animated microphone and audio waveform.
- Premium typography.
- Responsive desktop and mobile layouts.

Use existing project assets and dependencies where possible.

For new visual assets, prefer lightweight, locally manageable assets or CSS-based visual effects. Do not create huge background assets that make the page slow.

Provide reduced-motion and low-performance fallbacks.

The visual design must not compromise accessibility, readability or microphone controls.

5. Speaking navigation

Create the following areas inside the existing Speaking route:

- Adventure Map
- Free Conversation
- Guided Quests
- Speaking Journal
- Character Collection

Keep existing route conventions and navigation architecture.

Do not introduce a separate application shell.

Adventure Map

Create five fantasy locations:

1. Whispering Village — beginner.
2. Traveller's Harbour — beginner/intermediate.
3. Royal Academy — intermediate.
4. Enchanted Forest — intermediate/advanced.
5. Dragon's Citadel — advanced.

Each location should contain relevant speaking quests.

Locations may display locked, available, in-progress and completed states.

Allow learners to access Free Conversation from the beginning regardless of map progression.

Do not hardcode a progression system that conflicts with existing learner proficiency data.

6. Conversation modes

A. Free Conversation

Allow the learner to:

- Select an AI character.
- Select a topic or start a free conversation.
- Choose an appropriate difficulty.
- Start a real-time Gemini Live conversation.
- Speak naturally without predefined questions.
- Receive contextual responses.
- Interrupt the AI naturally where supported.
- Request slower speech.
- Request a hint.
- Ask for translation or explanation.
- Repeat the last sentence.
- End the session.

Use the existing Gemini Live connection and audio transport.

Do not implement a second audio pipeline unless repository inspection proves that the existing one cannot support a required capability.

All controls must reflect actual connection and session state.

Implement clear states for:

- Connecting.
- Listening.
- Processing.
- AI speaking.
- Muted.
- Reconnecting.
- Connection failed.
- Session ended.

Prevent duplicate session creation and duplicate event handlers.

Handle microphone permission denial, unavailable devices, network interruption, session expiry and reconnection safely.

B. Guided Quests

Create conversational missions with objectives, not static question-and-answer forms.

Example quests:

Whispering Village:

- Introduce yourself.
- Buy something from a merchant.
- Ask for directions.
- Order food.
- Ask about prices.

Traveller's Harbour:

- Book a hotel room.
- Ask about transport.
- Purchase a ticket.
- Explain a travel problem.

Royal Academy:

- Attend an interview.
- Introduce your experience.
- Explain a project.
- Present an opinion.

Enchanted Forest:

- Tell a story.
- Describe a mysterious place.
- Explain a problem.
- Continue an interactive story.

Dragon's Citadel:

- Debate a topic.
- Negotiate a solution.
- Explain a complex idea.
- Handle an unexpected situation.

A quest should include:

- Title.
- Description.
- Difficulty.
- Character.
- Scenario.
- Learning objectives.
- Completion criteria.
- Suggested vocabulary.
- Optional hints.
- Reward configuration.

The AI should behave naturally according to the scenario.

For example, a merchant should respond to the learner's questions and negotiate naturally, rather than simply reading predefined questions.

The quest should not be considered complete just because the learner has spoken for a certain number of seconds.

Use objective completion evidence from the conversation and a reliable completion check.

7. AI character system

Create an extensible character configuration system.

Initial characters:

1. Merchant Mira — shopping and everyday conversation.
2. Elder Orion — mentor, grammar and language guidance.
3. Traveller Aria — travel and storytelling.
4. Captain Rowan — interviews and challenging conversations.

Each character should have:

- Character ID.
- Display name.
- Description.
- Personality.
- Conversation style.
- Suitable scenarios.
- Difficulty range.
- Voice configuration compatible with the existing Gemini Live integration.
- Avatar or illustration reference.

Characters must work with the learner's selected learning language.

Character configuration must not be tied to one particular language.

Do not hardcode English-only instructions.

8. Multilingual requirements

LingoTrack supports multiple interface and learning languages.

Use the existing language catalogue as the source of truth.

The speaking system must:

- Respect the learner's existing selected learning language.
- Use the correct language code expected by the current backend and Gemini integration.
- Respect the learner's proficiency level.
- Adapt vocabulary and sentence complexity.
- Support appropriate character prompts in the selected language.
- Preserve interface-language translations.
- Avoid silently falling back to English.
- Handle unsupported voice or language capabilities transparently.

Audit the actual Gemini Live model and voice capabilities.

Do not claim every language is supported until verified.

Create or extend a language capability configuration if appropriate.

Test representative Indian and international languages available in the existing catalogue.

9. Live speaking screen

Design an immersive live conversation interface.

It should contain:

- Large character avatar or illustration.
- Character name and personality.
- Current location or quest.
- Conversation objective when in Guided Quest mode.
- Real-time audio waveform.
- Microphone control.
- Mute/unmute.
- End session.
- Optional live captions.
- Hint button.
- Translation/explanation controls.
- Connection status.
- Session duration.

The audio waveform must be driven by actual audio activity or existing audio-state events.

Character animation must reflect real session state:

- Idle.
- Listening.
- Thinking.
- Speaking.
- Disconnected.

Do not animate the character as speaking when there is no actual AI audio output.

Support keyboard accessibility and mobile touch controls.

10. Session analysis

After a session ends, show a Speaking Journal review.

Use the existing transcript and session data wherever available.

If the existing system does not provide a required field, identify the missing capability before adding it.

The review should include:

- Session duration.
- Language.
- Character.
- Conversation mode.
- Transcript.
- Grammar corrections.
- Suggested sentence improvements.
- Vocabulary used.
- New vocabulary recommendations.
- Fluency feedback.
- Comprehension feedback where measurable.
- Quest objective completion.
- Recommended next activity.

Pronunciation

Only display pronunciation scores if the underlying implementation provides suitable audio evidence.

A text transcript alone cannot reliably measure pronunciation.

If detailed pronunciation analysis is unavailable, show pronunciation practice recommendations without inventing numerical scores.

Feedback format

For each correction, show:

- Original sentence.
- Improved sentence.
- Explanation.
- Error category.
- One example.
- Option to practise the correction.

Do not interrupt the live conversation for every small error.

Prioritize feedback after the session, unless the learner explicitly requests an immediate correction.

11. Learning Orchestrator integration

Integrate Speaking with the existing LingoTrack Learning Orchestrator and existing services.

Expected workflow:

1. Speaking session ends.
2. Session summary becomes available.
3. Learner Analysis capability identifies recurring weaknesses.
4. Exercise generation capability creates relevant practice.
5. Existing revision service schedules or stores practice.
6. Existing progress service updates progress.
7. Existing XP service awards eligible XP.
8. The chatbot orchestrator recommends the next useful speaking activity.

Reuse existing agents and services.

Do not create a new agent if an existing service already performs the required task.

Do not put email delivery inside the real-time speaking workflow.

Do not make the learner wait for all background analysis before showing the session summary.

If background processing is appropriate, implement it using the existing job or workflow architecture.

All operations must be authenticated, idempotent where necessary and safe to retry.

12. XP and achievements

Integrate with the existing XP and achievement system.

Potential achievements:

- First Conversation.
- First Guided Quest.
- Five Conversations.
- Vocabulary Explorer.
- Confident Speaker.
- Quest Master.
- Seven-Day Speaking Streak.

Reward criteria must be explicit.

Do not award XP twice for duplicate session completion requests.

Do not introduce a competing XP balance.

13. Speaking Journal

Create a history view showing:

- Past sessions.
- Date and duration.
- Learning language.
- Character.
- Mode.
- Quest name if applicable.
- Session status.
- Feedback availability.
- Corrections.
- Recommended exercises.

Use pagination or existing pagination conventions.

Allow learners to reopen their own session reviews only.

Respect existing data ownership and privacy rules.

Do not expose another learner's transcript or progress.

14. Backend and database

First inspect existing speaking APIs and database models.

Reuse existing models and endpoints.

Only propose new backend structures if the current system cannot persist the required information.

Potential conceptual entities, only if genuinely needed:

- Speaking session.
- Speaking session transcript.
- Speaking analysis.
- Speaking quest definition.
- Speaking quest progress.
- Speaking character configuration.

Do not blindly create all these tables.

Separate static quest definitions from learner-specific progress when the current architecture supports that pattern.

Use existing SQLAlchemy, Pydantic, Alembic and repository/service conventions.

Validate all request payloads.

Enforce authentication and user ownership.

Do not store API keys, secrets or raw audio unnecessarily.

If audio retention is not already supported and explicitly required, do not add permanent raw-audio storage.

If a migration is necessary, provide the migration proposal and wait for approval before applying it.

15. UI and performance requirements

- Reuse existing design tokens and components.
- Avoid unnecessary dependencies.
- Use lazy loading for heavy visuals.
- Avoid oversized 3D assets.
- Keep the map responsive.
- Provide a fallback for browsers with limited graphics support.
- Provide reduced-motion support.
- Ensure the live speaking controls remain usable on small screens.
- Avoid excessive animation during active conversation.
- Provide meaningful loading, error and empty states.
- Preserve existing dark/light theme conventions if available.

16. Testing requirements

Add or update tests for:

Frontend:

- Adventure map rendering.
- Mode selection.
- Character selection.
- Quest selection.
- Language selection.
- Live connection states.
- Microphone permissions.
- Reconnection.
- Session termination.
- Journal rendering.
- Error handling.
- Responsive controls.

Backend:

- Authentication.
- Session creation.
- Session ownership.
- Session completion.
- Duplicate completion protection.
- Transcript persistence where supported.
- Analysis generation.
- XP idempotency.
- Quest completion.
- Language validation.
- Integration with existing progress and revision services.

Gemini Live tests must use mocks or test doubles where appropriate.

Do not claim that mocked tests prove real microphone or Gemini Live functionality.

Run the existing full test suites and report any pre-existing failures separately.

17. Implementation workflow

Work in the following order.

Phase 0 — Audit:

- Inspect repository.
- Document existing speaking architecture.
- Identify reusable components and APIs.
- Identify missing capabilities.
- Report the implementation plan.

Phase 1 — UI:

- Build Adventure Map.
- Build character selection.
- Build quest selection.
- Build mode selection.
- Build responsive layouts.

Phase 2 — Live integration:

- Integrate Free Conversation.
- Integrate Guided Quests.
- Preserve Gemini Live.
- Handle session lifecycle and errors.

Phase 3 — Session review:

- Transcript.
- Grammar corrections.
- Vocabulary.
- Feedback.
- Speaking Journal.

Phase 4 — Learning integration:

- Learner analysis.
- Exercise recommendations.
- Revision integration.
- XP and achievements.
- Learning Orchestrator integration.

Phase 5 — QA:

- Run frontend checks.
- Run backend checks.
- Run relevant regression tests.
- Fix issues introduced by the implementation.
- Document remaining limitations.

Do not skip the audit.

After the audit, continue implementation if the repository and existing architecture support it safely. Do not stop after writing a plan.

If a destructive change, production database change, new migration application, paid service, or external credential is required, stop and request approval for that specific action.

18. Final deliverables

At completion, provide:

1. Architecture of the updated Speaking feature.
2. Files created.
3. Files modified.
4. Backend endpoints reused or added.
5. Gemini Live integration details.
6. Database changes proposed, if any.
7. UI features completed.
8. Agent/service integrations completed.
9. Tests actually executed and their results.
10. Remaining limitations.
11. Exact local run instructions.

Most important: deliver an immersive adventure experience while preserving the existing LingoTrack functionality and Gemini Live integration.