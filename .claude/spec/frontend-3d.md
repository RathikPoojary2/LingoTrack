LingoTrack — Interactive 3D Fantasy Adventure World

Inspect my existing LingoTrack React frontend and implement a beautiful, immersive, interactive 3D fantasy world using Three.js, React Three Fiber, and Drei. I cannot install Blender on my work laptop, so create the entire initial 3D scene using code without requiring Blender, Spline, or external 3D model files.

1. Visual Design

Use the attached fantasy dashboard image as the visual reference. Create a vibrant, polished 3D game world featuring:

- Floating islands at different heights and distances.
- A grand magical castle, forests, waterfalls, bridges, and fluffy clouds.
- Glowing green, blue, purple, and golden portals.
- A winding, luminous pathway connecting the learning islands.
- A cute fantasy mascot named Lumo.
- Soft sunlight, atmospheric depth, sparkling particles, subtle shadows, and smooth animations.
- A colorful fantasy-adventure aesthetic, not a plain dashboard with ordinary cards.

2. Interactive Learning Map

- Represent learning units as distinct islands or portals.
- Make portals clickable, with hover animations and visual feedback.
- Connect each portal to the corresponding existing learning unit using the project's current routes and APIs.
- Display completed, current, and locked units using actual learner progress data.
- Show a clear next-lesson action and progress indicators.
- Do not invent unit IDs, progress values, or API responses.

3. User Interface

- Preserve the existing LingoTrack navigation, authentication, and working pages.
- Integrate the 3D world into the appropriate existing dashboard or learning-map page.
- Overlay readable React UI for progress, XP, streaks, lesson details, and actions where supported by existing data.
- Keep the interface responsive for laptops and mobile devices.
- Add loading and error states, accessible controls, and a non-3D fallback if WebGL is unavailable.
- Optimize rendering so the scene does not unnecessarily slow down the app.

4. Technical Requirements

- Inspect the existing folder structure, dependencies, routing, and API integration before editing.
- Use procedural 3D geometry, materials, lighting, and animations. Do not require external model files.
- Install only necessary dependencies and use the existing package manager.
- Keep 3D scene components modular and maintainable.
- Respect reduced-motion preferences.
- Use the installed UI/UX Pro Max skill if available. Do not use 21st.dev.

5. Preserve Existing Functionality

- Do not rewrite the application or rebuild it from scratch.
- Do not break Google login, onboarding, lessons, practice, speaking, vocabulary, revision, achievements, settings, or admin functionality.
- Do not change FastAPI business logic, API contracts, database schema, or folder structure unnecessarily.
- Do not modify Neon data, apply migrations, or run modified database seeds.
- Reuse existing components and APIs wherever possible.

6. Implementation and Verification

First inspect the project, then implement the smallest complete working 3D scene directly in the existing frontend. Do not stop at a plan or static mockup.

After implementation:

1. Run the existing frontend checks and tests.
2. Fix errors caused by your changes.
3. Verify the scene renders and portal interactions work.
4. Report the files changed, commands run, actual test results, and any remaining limitations.

Priority: Make the world feel like an explorable 3D fantasy game, with floating islands and glowing portals filling the learning-map area. Deliver a working first version before adding unnecessary complexity.