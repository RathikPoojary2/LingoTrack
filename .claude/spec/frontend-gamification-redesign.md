LingoTrack — Fantasy Adventure World

Complete Frontend Visual Transformation and Gamification Specification

1. Mission

Transform the existing LingoTrack application into a visually stunning, immersive, interactive fantasy-adventure language-learning game.

The current application already has a working frontend and backend. The problem is that the interface does not yet feel sufficiently immersive, animated, playful, or game-like.

I want the application to feel like entering a beautiful fantasy game world: floating islands suspended among clouds, enchanted forests, magical castles, glowing portals, winding quest paths, colorful landscapes, collectible treasures, and an expressive original companion character that guides learners throughout their journey.

The visual target is a polished 3D fantasy-adventure game environment combined with a usable, modern web application. Do not produce a generic dashboard with a fantasy background. The entire interface must feel designed around this world.

Implement the changes in the existing project. Do not rebuild the backend or discard working frontend functionality.

---

2. Mandatory design direction

Use the installed UI/UX Pro Max skill as the sole UI/UX design guidance tool.

Do not use 21st.dev, its templates, its components, or copied code.

Before implementation, inspect the installed UI/UX Pro Max skill instructions and the current frontend architecture. Use the skill to establish a consistent design system, then implement it throughout the application.

Visual reference

The design should combine these visual characteristics:

- A whimsical, colorful fantasy world with floating islands.
- Soft, voluminous clouds and atmospheric depth.
- Enchanted forests, waterfalls, castles, bridges, and magical libraries.
- Glowing circular portals marking lesson destinations.
- Winding paths connecting learning levels.
- Original cute fantasy creatures with expressive faces.
- Soft 3D objects with polished materials, rounded silhouettes, and convincing lighting.
- Colorful environments with a premium animated-game aesthetic.
- Floating stars, magical particles, runes, fireflies, and small environmental animations.
- Richly illustrated compositions instead of empty backgrounds.
- Carefully layered foreground, middle-ground, and background elements.

Use the supplied visual references in the conversation as inspiration. Do not assume those references are downloadable project assets. Recreate the aesthetic using original assets, appropriate libraries, CSS, SVG, or properly licensed illustrations.

Color palette

Use this as the initial design direction. Refine the precise shades through UI/UX Pro Max.

Color| Hex| Usage
Magic violet| "#7560D9"| Primary brand, magical portals, main actions
Sky blue| "#73C9F2"| Sky, atmospheric backgrounds, secondary accents
Enchanted mint| "#73D6A1"| Success states, growth, progress
Coral| "#FF927E"| Character accents, interactive highlights
Golden sun| "#FFE18A"| XP, treasure, stars, achievements
Deep indigo| "#29264F"| Main text, contrast, night accents
Warm cream| "#FFF6E7"| Readable content surfaces
Lavender mist| "#EAE5FF"| Secondary surfaces and cards

Use rich, illustrated environments with readable foreground panels. The interface must not become a predominantly dark night-themed application.

Avoid plain white backgrounds as the dominant visual treatment. Use cream, lavender, sky gradients, landscape illustrations, and layered surfaces.

Maintain strong text contrast. Never sacrifice readability for visual effects.

---

3. Create an original fantasy universe

Develop a consistent visual universe specifically for LingoTrack.

Main companion: Lumo

Preserve the existing Lumo mascot where practical, but redesign or enhance it to fit the fantasy world.

Lumo should feel like a small, adorable magical companion with:

- A recognizable silhouette.
- Large expressive eyes.
- Soft 3D-style materials and appealing proportions.
- Small magical details, such as glowing markings, floating particles, or a tiny magical accessory.
- A consistent appearance across every screen.
- Multiple expressive states.

Required mascot states:

1. Idle — gently floating or blinking.
2. Greeting — waving and welcoming the learner.
3. Teaching — pointing to a phrase or presenting a magical object.
4. Listening — focused expression with a microphone or sound-wave effect.
5. Thinking — subtle thinking animation.
6. Correct answer — joyful reaction with stars.
7. Incorrect answer — supportive expression that encourages another attempt.
8. Lesson complete — celebratory pose.
9. Achievement unlocked — excited reaction.
10. Loading — a small magical animation rather than a generic spinner.

Use original illustrations, SVG artwork, CSS animations, or properly licensed assets.

Do not use copyrighted characters from existing fantasy franchises.

The same companion should appear throughout the application so that users develop familiarity with it.

The fantasy world

Create a coherent world with distinct destinations:

- Cloudhaven: the welcoming starting area.
- Whispering Woods: greetings, listening, and basic vocabulary.
- Crystal Library: words, meanings, and revision.
- Rune Workshop: grammar and sentence construction.
- Echo Caverns: listening and speaking challenges.
- Conversation Village: practical everyday conversations.
- Sky Castle: advanced milestones and major achievements.

These are visual destination concepts, not permission to fabricate course availability or unlock states. Connect them to real courses and units when appropriate. If content is unavailable, show a clearly labeled future destination instead of pretending it is playable.

---

4. Landing page: entering the fantasy world

The landing page must feel like a magical entrance into the application.

Hero composition

Create a full-width, richly illustrated hero section with a 16:9 visual composition where appropriate.

The hero should contain:

- A luminous fantasy sky with soft clouds.
- A floating island with green hills and a magical castle.
- A waterfall or stream flowing off the island.
- Small floating islands in the background.
- A glowing portal or magical gateway.
- Lumo floating near the main message.
- Floating letters, vocabulary tiles, tiny stars, and magical particles.
- Layered depth and subtle parallax where practical.
- A clear visual path that directs attention to the primary call to action.

Use a balanced layout: the headline and actions occupy a clear content area, while the illustrated world provides the visual focus.

Suggested headline:

"Your language adventure begins here."

Supporting message:

"Explore magical worlds, solve language quests, and discover a new way to learn."

Primary action: Start Your Adventure

Secondary action: Try a Mini Quest

The primary action should open the existing registration or authentication flow. The secondary action should launch a real, interactive sample lesson.

Do not create a fake sign-in flow.

Hero animations

Implement purposeful animations:

- Clouds drift slowly.
- Floating islands move subtly at different speeds.
- Lumo bobs gently in the air.
- The portal emits a soft glow.
- Tiny particles move around magical objects.
- Vocabulary cards float at slightly different depths.
- Buttons respond to hover, focus, and press.
- The environment reacts subtly to pointer movement on desktop.
- Scrolling reveals subsequent sections through smooth transitions.

Respect reduced-motion preferences and disable expensive parallax on devices where it would hurt usability or performance.

Interactive language preview

Include a language-selection experience that uses the real language catalog returned by the backend.

When a visitor selects a language, show an appropriate sample lesson or a truthful message that the language is not yet available for learning.

Do not show a language as learnable simply because it exists in the interface-language catalog.

Playable sample lesson

The landing page must contain a genuinely playable mini quest.

Example:

The learner is asked to arrange German words to create a simple greeting.

- Words appear as magical tiles.
- Tiles can be dragged or tapped.
- Selected tiles move into a sentence area.
- Incorrect arrangements can be corrected.
- A hint can be requested.
- The learner can reset the attempt.
- The answer is checked against the sample lesson's actual expected answer.
- A correct answer triggers a magical reward animation.
- Lumo celebrates the result.
- The visitor can start another sample or begin registration.

This sample is local-only. It must not create real user progress, award actual backend XP, or write any records to the database.

---

5. Dashboard: an illustrated adventure map

The dashboard is the most important authenticated screen.

It must feel like a fantasy game's world map rather than an ordinary statistics dashboard.

Main layout

Create a rich landscape environment with:

- A large illustrated floating-island map.
- A winding path connecting quest destinations.
- Mountains, trees, clouds, rivers, castles, bridges, and magical structures.
- Circular or uniquely shaped lesson portals.
- Animated particles near available destinations.
- A consistent map legend and progress display.
- A compact profile and settings area.
- A daily quest panel.
- A visible continuation action.

The map should occupy the main visual area without making navigation confusing.

Use layered SVGs, CSS illustrations, optimized image assets, or other lightweight techniques. Do not require a heavy 3D engine unless it provides a clear benefit.

Quest-node states

Every node must visually distinguish:

- Locked.
- Available.
- In progress.
- Completed.
- Current recommended destination.

Example:

- Locked destinations appear faded or covered by clouds.
- Available destinations have a subtle magical glow.
- The active destination pulses gently.
- Completed destinations display a checkmark, star, or completed seal.
- The recommended next destination receives a clear visual highlight.

Use the actual course, unit, and unlock information returned by the backend.

Never allow frontend state alone to unlock a unit.

Progress and goals

Display actual backend values for:

- Total XP.
- Daily XP goal.
- Current streak.
- Completed units.
- Course progress.
- Continue-learning destination.
- Due revision words.
- Achievement progress where available.

Present these as attractive fantasy-themed elements, such as magical energy, quest scrolls, star collections, or treasure meters.

Do not fabricate values or show arbitrary percentages.

Responsive behavior

On desktop, show a wide illustrated world with navigation and contextual panels.

On mobile, recompose the map into a vertical or scrollable adventure path. Do not simply shrink the desktop map until text becomes unreadable.

Quest destinations must remain accessible with touch, keyboard, and assistive technology.

---

6. Lesson player: make every question a game

The existing lesson player must be redesigned, not replaced with static mockups.

Each lesson should feel like a distinct activity taking place inside the fantasy world.

Shared lesson layout

Include:

- A clear exit or back action.
- Unit and activity title.
- Progress indicator.
- Current question number.
- Lumo's relevant reaction.
- The question content.
- Contextual background artwork.
- Clear controls for checking, replaying, hinting, retrying, and continuing where supported.
- An animated feedback area.
- A completion state.

Keep the question and its controls visually dominant.

Do not place decorative effects behind text where they reduce readability.

Activity 1: vocabulary challenge

Present the German word or phrase in a magical scroll, floating rune, or glowing crystal.

The learner interacts with the available answers through visually distinctive cards.

Use contextual illustrations where useful.

After submission:

- Show the actual correctness result.
- Display the supported meaning and explanation.
- Give Lumo an appropriate reaction.
- Animate the card or crystal to indicate the result.
- Allow continuation or retry according to the existing learning rules.

Never reveal the answer before submission if the API is designed to hide it.

Activity 2: sentence-building spell

The learner must construct a sentence using draggable word tiles.

Design the interface as a rune workshop or magical writing table.

Required interactions:

- Drag a word into the sentence area.
- Tap a word to add it.
- Tap a selected word to remove it.
- Rearrange selected words.
- Undo the previous action.
- Reset the attempt.
- Request a hint if supported.
- Submit the constructed answer.

Provide visible tile states for available, selected, incorrect-placement feedback, and submitted answers.

Support keyboard and touch interaction in addition to drag-and-drop.

Do not calculate backend scoring independently in the frontend.

Activity 3: matching magic

Replace the ordinary matching layout with a satisfying pair-connection game.

Show two sets of cards:

- German words on one side.
- Their meanings, pictures, or other matching items on the other.

Interactions:

- Drag one card onto another.
- Alternatively, tap the first card and then its matching pair.
- Animate a magical trail connecting selected cards.
- When a pair is correct, animate it into a completed state.
- Display a gentle shake or color cue for an incorrect attempt.
- Allow the learner to retry without losing already completed pairs when the underlying activity supports that behavior.
- Show progress as the learner completes the pairs.

Use the actual matching question structure and backend validation rules.

Do not expose answer keys through client-side data.

Activity 4: fill-in-the-blank

Present a sentence with a missing word, illustrated context, and a clear answer area.

Depending on the actual question format, use draggable word tiles, a selectable word bank, or an accessible text input.

When the answer is checked, animate the result and show the available explanation.

Activity 5: ordering

Present words or sentence fragments as movable cards.

Let the learner arrange them into the intended order.

Provide:

- Drag-and-drop reordering.
- Tap-based alternatives.
- Reset and undo.
- Visual progress.
- Clear submitted-answer feedback.

Activity 6: listening

Make listening an active task.

- Present an animated tutor or magical audio artifact.
- Provide an obvious replay control.
- Show sound-wave animations while audio plays.
- Present the supported question interaction after listening.
- Keep captions and translations consistent with the exercise's rules.
- Do not reveal information that is intentionally hidden before answering.

Handle unavailable audio references honestly.

Activity 7: image selection

Use the actual image-selection question data.

Present meaningful visual choices in a polished, responsive grid. Animate selection and submitted feedback.

Do not invent image URLs or substitute unrelated stock images for required learning content.

If valid media is missing, show a clear fallback state and document the content gap.

---

7. Speaking: the learner must speak, not just listen

Speaking is a major requirement.

In the current experience, the learner can encounter a tutor-led lesson without being required to participate verbally. Improve this so that speaking is a meaningful part of the learning experience.

Inspect the existing Gemini Live integration and reuse the actual implementation. Do not create a fake microphone interaction.

Speaking interaction sequence

1. Lumo or the tutor appears in a speaking state.
2. The tutor speaks the German phrase or asks a question.
3. Show the German sentence and its meaning in the selected interface language, following the exercise's rules.
4. Wait for the tutor to finish.
5. Clearly invite the learner to speak.
6. Activate the microphone only after the required user permission and interaction.
7. Display a live listening animation and sound waveform while audio is being captured.
8. Process the response through the existing supported speech service.
9. Show the recognized response when the service provides it.
10. Evaluate correctness only using a supported evaluation mechanism.
11. Show encouraging feedback, useful corrections, and a retry option.
12. Let the learner replay the tutor or continue when appropriate.

Example:

Tutor: "Guten Tag! Wie geht es dir?"

The learner speaks a suitable German response.

The app shows what it actually recognized and provides accurate, supported feedback.

Speaking states

Implement clear states for:

- Waiting for the tutor.
- Tutor speaking.
- Ready for the learner.
- Listening to the learner.
- Processing.
- Correct response.
- Incorrect or incomplete response.
- Silence or timeout.
- Microphone permission denied.
- Network or provider error.
- Session disconnected.
- Retry available.

Do not fake transcription, pronunciation scoring, or correctness.

If the current Gemini implementation supports conversational feedback but not reliable pronunciation scoring, do not invent a pronunciation score. Explain the actual limitation and provide the supported feedback experience.

The learner should be able to retry without accidentally awarding duplicate XP or duplicating progress records.

---

8. Hindi and interface-language localization

The existing application has a limited translation catalog. Inspect how interface strings are currently resolved.

When a learner selects Hindi as the interface language:

- Navigation should appear in Hindi where translated.
- Question instructions should be in Hindi where supported.
- Action buttons should use Hindi labels.
- Feedback, hints, errors, and lesson completion messages should use Hindi where supported.
- Accessible labels should be localized.
- German learning content should remain German.
- English meanings should remain available wherever the exercise requires them.

Do not mix English labels randomly into a Hindi interface.

Create a maintainable localization resource for frontend-owned strings if appropriate. Keep translation logic separate from business logic.

Do not use a live machine-translation call for every render.

Do not claim that the entire app is translated if some strings remain unsupported. Report the exact remaining gaps.

---

9. Fantasy-themed revision and vocabulary

Transform vocabulary revision into a collectible discovery experience.

Each vocabulary item can appear as:

- A rune card.
- A magical scroll.
- A crystal or collectible token.
- An illustrated word card.

Display the actual vocabulary word, supported meaning, mastery state, and revision status.

Create visual states for:

- Learning.
- Needs review.
- Mastered.

Use the actual mastery and revision data from the backend.

Animations should celebrate meaningful progress without changing scoring rules.

When the learner answers revision questions, submit them through the existing answer API and reflect the server response.

Do not create fake mastery values, invent a review schedule, or change the backend's mastery algorithm.

---

10. Achievements and rewards

Build a polished magical achievement collection.

Use treasure chests, badges, stars, enchanted objects, quest seals, or collectible illustrations.

Show:

- Actual earned achievements.
- Locked achievements where the API supports them.
- Real progress toward milestones where available.
- A celebration when a newly earned achievement is confirmed by the backend.

Use an animated reward sequence with:

- A brief burst of stars or particles.
- A glowing object or badge.
- An XP count-up based on actual server-confirmed values.
- Lumo's celebration animation.
- A clear Continue button.

Do not award XP or achievements from animation completion.

Protect against duplicate rewards caused by React re-renders, retries, repeated submissions, or duplicate API requests.

---

11. Expand the three-unit learning path

The current course displays only three units. Investigate why before changing anything.

Inspect:

- Existing database and seed data.
- Published and unpublished units.
- Course and unit filters.
- Language-specific content availability.
- Frontend assumptions about course counts.
- Any backend restrictions affecting visibility.

Prepare a coherent German A1 learning path with progressively more advanced topics, where supported by the existing MVP.

Potential destinations include:

1. Greetings and polite expressions.
2. Introducing yourself.
3. People and family.
4. Numbers and basic information.
5. Everyday objects.
6. Food and drinks.
7. Time and daily routines.
8. Places and directions.
9. Shopping and useful phrases.
10. Simple everyday conversations.

These are curriculum suggestions, not existing database facts.

Each published unit should have sufficient valid content to support its intended learning activities.

Check that every new question has:

- Correct answer data.
- Valid distractors where relevant.
- Accurate meanings and explanations.
- Valid question types and options.
- Correct vocabulary relationships.
- A valid course and unit association.
- Required media when the question type needs it.
- A supported scoring and submission path.

Create deterministic, idempotent seed changes where required.

Test changes against a local database first.

Do not publish unreviewed draft content merely to increase the number of visible units.

Do not apply migrations or run modified seeds against Neon without my explicit approval.

Do not delete or reset existing Neon data, user accounts, answers, XP, vocabulary history, or learning progress.

If some content needs human review, keep it unpublished and report the precise remaining work.

---

12. Navigation and information architecture

Make the application easy to navigate without breaking the fantasy atmosphere.

Use a consistent navigation model for:

- Home / Dashboard.
- Learn / Adventure Map.
- Practice.
- Revision.
- Vocabulary.
- Achievements.
- Settings.
- Admin, when authorized.

Desktop can use a compact navigation rail or themed navigation panel.

Mobile should use an accessible, responsive navigation pattern.

Each navigation destination should have a clear active state and meaningful iconography.

Avoid making every screen look identical. Use the same design system while adapting the environment to the purpose of each activity.

For example:

- Dashboard: floating islands and quest paths.
- Speaking: a calm enchanted conversation setting.
- Grammar: a rune workshop.
- Revision: a magical library.
- Achievements: a treasure hall.
- Practice: interactive challenge rooms.

These environments should remain lightweight and maintainable.

---

13. Animation and interaction standards

Use suitable libraries already present in the project. Where necessary, evaluate compatible tools such as Motion and dnd-kit.

Prefer CSS, SVG, and lightweight animations when they are sufficient.

Implement:

- Gentle floating and bobbing.
- Subtle cloud movement.
- Portal glows and pulse effects.
- Animated quest-path progress.
- Interactive word tiles.
- Matching connection effects.
- Sentence-tile movement.
- Mascot expressions.
- Button hover, focus, and press feedback.
- Smooth transitions between lesson stages.
- Confetti or particles for meaningful celebrations.
- Loading animations that fit the fantasy universe.

Avoid:

- Constant movement behind important text.
- Excessive particles.
- Flashing effects.
- Large video backgrounds without a clear benefit.
- Heavy 3D rendering that degrades mobile performance.
- Long animations that delay answering or navigation.
- Animations that cannot be disabled for reduced-motion users.

The app must remain usable even if animations fail or are disabled.

---

14. Technical requirements

Preserve the existing project architecture.

If the frontend is already React and TypeScript, continue using the existing stack.

- Keep API clients separate from UI components.
- Reuse existing authentication and session handling.
- Reuse actual backend API contracts.
- Keep request and response types accurate.
- Handle loading, empty, success, and error states.
- Keep the API base URL configurable through environment variables.
- Never expose provider secrets in browser code.
- Never fabricate progress, XP, unlocks, or achievements.
- Keep admin authorization enforced by the backend.
- Do not rewrite working backend functionality.
- Do not change the backend API merely to simplify a visual interaction.

Do not use hardcoded production data as a replacement for missing endpoints or database content.

If a required feature is unsupported by the backend, identify the gap and implement the remaining work without inventing successful responses.

---

15. Accessibility, responsive design, and performance

The visual experience must work on real devices.

Required checks:

- Mobile portrait and landscape.
- Tablet.
- Desktop.
- Keyboard navigation.
- Screen-reader labels.
- Visible focus states.
- Adequate contrast.
- Reduced-motion behavior.
- Touch-friendly controls.
- Drag-and-drop alternatives.
- Loading and error recovery.
- Audio controls.
- Microphone permission failures.
- Expired sessions.
- Slow network connections.

Optimize images, SVGs, fonts, and animation assets.

Avoid unnecessarily loading large assets on screens where they are not needed.

Use lazy loading for appropriate visual resources and split code where it materially improves initial load time.

Keep lesson text readable over illustrated backgrounds.

---

16. Verification and testing

Run the existing checks before and after implementation.

Preserve the current working functionality and existing tests.

Add or update tests for:

- Landing-page interactions.
- Language selection.
- Authentication and session handling.
- Lesson answer submission.
- Matching through drag-and-drop and tap-to-select.
- Sentence construction.
- Correct and incorrect answer feedback.
- Speaking states and provider failures.
- Hindi localization.
- XP and progress updates.
- Locked and completed units.
- Empty course and revision states.
- Mobile responsiveness.
- Accessibility.
- No secrets in browser code.

Run the actual frontend type-check, lint, unit tests, production build, and available browser tests.

Fix regressions caused by the redesign.

Do not claim a real Google sign-in, Gemini session, or Neon integration test passed unless it actually ran.

Do not write test data to Neon without my explicit approval.

---

17. Execution instructions

Work in the existing repository.

1. Inspect the current application and UI/UX Pro Max instructions.
2. Establish the Fantasy Adventure design system.
3. Implement the visual transformation across the entire frontend.
4. Implement the real interactive lesson improvements.
5. Investigate and address the three-unit content limitation.
6. Improve localization.
7. Run tests and fix regressions.
8. Produce a final implementation report.

Do not stop after writing a plan, changing a color palette, or redesigning the landing page only.

Do not create a new specification workflow or wait for approval between routine frontend tasks.

Make conservative implementation decisions that preserve existing functionality.

Do not alter approved business logic or perform destructive database operations.

Final report

Report:

- Screens redesigned.
- Design system and asset approach.
- New interactions implemented.
- Speaking capabilities actually verified.
- Interface languages supported and remaining translation gaps.
- Learning-content additions and their publication status.
- Files and dependencies changed.
- Actual test, lint, type-check, and build results.
- Any required database operations awaiting explicit approval.
- Any remaining blockers.

Definition of done

LingoTrack should feel like entering a colorful, magical adventure world. The landing page must be immersive, the learning map must feel explorable, lesson activities must be genuinely playable, speaking must involve real learner participation, and progress and rewards must reflect real backend data.

The final result must be visually rich, responsive, accessible, maintainable, and consistent across the entire application.

Begin implementation now. Complete all safe, implementable frontend work in one continuous pass. Preserve the working backend and existing user data.