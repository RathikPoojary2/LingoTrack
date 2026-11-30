LingoTrack Frontend — UI/UX Pro Max Only

Build the complete LingoTrack frontend using UI/UX Pro Max as the sole UI/UX design guidance tool.

Main objective

Create a beautiful, highly interactive, game-like language-learning application. The experience should feel playful, immersive, modern, and rewarding. Do not build a generic SaaS dashboard or a collection of static pages.

1. Inspect before implementing

- Inspect the existing repository, "mvp.md", "CLAUDE.md", backend API routes, authentication flow, schemas, and environment configuration.
- Inspect the existing frontend setup, if any.
- Check whether UI/UX Pro Max is installed and follow its actual installation and usage instructions if needed.
- Use UI/UX Pro Max to establish the design system before implementing the UI.
- Do not use 21st.dev, its templates, components, or copied code.
- Do not change or rewrite the completed backend to accommodate the frontend.

2. Design system

Use UI/UX Pro Max to select and apply a consistent design system for a gamified language-learning product.

The visual identity should include:

- A distinctive, friendly original mascot.
- Vibrant but balanced colors.
- Rounded learning cards, expressive illustrations, polished typography, and clear visual hierarchy.
- Smooth transitions and purposeful micro-interactions.
- Responsive layouts for mobile, tablet, and desktop.
- Accessible contrast, keyboard navigation, reduced-motion support, and appropriate touch targets.

Avoid generic template styling, excessive gradients, excessive glassmorphism, clutter, and animations that slow down learning.

3. Landing page

Create a complete public landing page featuring:

- An animated hero section with an original mascot.
- A compelling headline: “Learn a new language. Play your way.”
- A clear Start Learning Free action.
- An interactive language-selection preview.
- A playable sample lesson using draggable word tiles.
- An animated XP reward when the visitor answers correctly.
- A visual preview of the learning adventure map.
- Feature sections for lessons, practice, revision, progress, and achievements.
- A clear login/register flow.
- A polished footer and responsive navigation.

The sample lesson must be genuinely interactive, not a static mockup. It must not award real account XP or write fake learning progress to the backend.

4. Learner application

Implement all applicable frontend screens supported by the existing backend:

- Google login and authentication states.
- Onboarding and language preferences.
- Dashboard with real progress, XP, streak, daily goal, revision status, and continue-learning information.
- Illustrated course and unit learning path.
- Lesson player with question types supported by the backend.
- Interactive matching and drag-and-drop sentence activities.
- Practice categories and question delivery.
- Vocabulary, revision, and mastery views.
- Achievements and milestone displays, where supported by actual backend APIs.
- Profile, settings, loading, empty, error, and completion states.

Implement an admin interface only for the admin functionality actually supported by the backend. Protect admin pages and actions using server-enforced authorization.

5. Game-like interactions

Use appropriate animation and interaction libraries where beneficial, such as Motion and dnd-kit, after checking compatibility with the existing stack.

Implement:

- Animated answer feedback.
- Progress transitions and XP reward animations.
- Lesson completion celebrations.
- Interactive word tiles and matching exercises.
- Clear locked, available, in-progress, and completed states.
- Optional sound effects with mute controls.
- Reduced-motion alternatives.
- Useful retry and recovery states.

Interactions must be functional. Do not add decorative controls that do nothing.

6. Real backend integration

- Use the existing backend as the source of truth.
- Inspect actual request and response schemas before connecting screens.
- Reuse the established authentication and session mechanism.
- Configure the API base URL through environment variables.
- Handle cookies, CORS, loading states, network errors, validation errors, and expired sessions correctly.
- Use actual backend data for progress, answers, XP, revision, and achievements.
- Never fabricate user progress, scores, unlocked units, or achievements.
- Do not hardcode API responses or replace missing endpoints with fake success behavior.
- If a required API is missing, document the exact gap instead of modifying the backend without permission.

7. Code quality

- Preserve the existing project structure where practical.
- Use the existing framework; if there is no frontend, use React and TypeScript with a suitable Vite setup.
- Use reusable, typed components and maintainable feature-based organization.
- Keep API clients, types, hooks, components, and pages appropriately separated.
- Avoid duplicating business logic already implemented by the backend.
- Use environment variables for configuration and never commit secrets.
- Optimize images, animations, and bundles for mobile performance.

8. Execution and verification

Implement the complete frontend in one continuous pass. Do not stop after generating a design plan or building only the landing page.

Run the available linting, type checks, and tests. Add relevant tests for interactions, API handling, authentication states, and important learning flows. Fix issues introduced by the implementation.

Verify that the frontend builds successfully and that existing backend contracts remain unchanged. Do not claim end-to-end verification unless it was actually performed.

Finish with a report of implemented screens, design choices, dependencies, commands to run the frontend, required environment variables, test results, and any genuine blockers.

Final requirement: LingoTrack must feel like a polished, interactive learning game from the first landing-page interaction through completing a lesson. Use UI/UX Pro Max only for design guidance; implement the actual application functionality in the project code.