# LingoTrack — Separate Admin Portal Redesign

Use the **attached reference image as the primary visual reference** and completely redesign the existing LingoTrack admin experience into a separate, premium **Admin Portal**.

## 1. Separate Admin Portal

The admin dashboard must be visually and structurally separate from the learner dashboard.

- Create a dedicated admin layout, navigation sidebar, header, overview, and management pages.
- Keep the existing learner dashboard exclusively for learner features.
- Admin users should access the separate admin portal after authentication using the existing role and authorization logic.
- Learners must never see admin pages or access admin APIs without authorization.
- Reuse existing authentication and routing where possible. Do not create a second authentication system.
- Inspect the existing routes first and choose the appropriate admin route without breaking current links.

## 2. Match the Reference Image

Recreate the visual direction of the attached image:

- Immersive 3D fantasy kingdom with floating islands, castles, waterfalls, clouds, glowing pathways, and magical lighting.
- Premium navy sidebar with gold highlights, a distinct Admin Portal identity, and an animated Lumo mascot.
- A visually rich hero area with a welcome message and the fantasy kingdom environment.
- Elegant statistics integrated into the design instead of a page dominated by identical rectangular cards.
- Soft blue, aqua, gold, indigo, and green colors with polished typography and subtle glass-like surfaces.
- Clean, information-dense management sections with consistent spacing and responsive behavior.

Use Three.js, React Three Fiber, and Drei for lightweight procedural 3D elements where useful. I cannot install Blender on my work laptop. Do not require Blender, Spline, paid assets, or external 3D model files.

## 3. Admin Navigation

Create a dedicated sidebar with these sections, mapped to existing functionality where available:

- Dashboard
- Users
- Languages
- Courses
- Content
  - Units
  - Questions
  - Vocabulary
- Analytics
- Platform Activity
- Settings

Do not add fake functionality for sections that have no existing backend support. Identify missing functionality separately.

## 4. Dashboard Overview

Display real data from existing APIs, including:
- Total users and active users, where supported.
- Supported learning languages.
- Courses and published units.
- Published, draft, and total questions.
- Vocabulary entries and content publication status.
- Recent platform activity, if available.
- Learning-world overview and course progress.

Use attractive visualizations, meaningful charts, compact data tables, and contextual summaries. Never use hardcoded sample statistics or fabricate activity.

## 5. Country Flags and Languages

**Use recognizable country flags alongside language names throughout the admin portal.**

- Add flags to the language overview, course filters, user language columns, content management, analytics, and language selectors wherever appropriate.
- Use actual language metadata from the existing language API or database.
- Map languages to appropriate flags using explicit metadata rather than unreliable string matching.
- Handle languages associated with multiple countries correctly. For example, Spanish and English should not be represented as belonging exclusively to one country.
- Use flag icons or emoji where appropriate, with accessible language labels so the interface does not depend on color or flags alone.
- Distinguish interface languages from languages available for learning.
- Clearly show which learning languages have published courses and which have missing or unpublished content.

## 6. Management Pages

**Users:** Searchable directory, role and status filters, account details, and existing enable/disable actions.

**Languages:** Language metadata, learning availability, flag, course availability, and publication completeness.

**Courses and Units:** Visual learning-world map, unit status, publishing controls, and existing pass thresholds.

**Content:** Searchable question and vocabulary workspace with language, type, and publication filters. Make drafts and published items easy to distinguish.

**Analytics:** Responsive charts and summaries derived from real data.

Preserve all existing supported admin operations and confirmation flows.

## 7. Technical Constraints

- Inspect the project structure, admin routes, authorization checks, API clients, and existing components before making changes.
- Preserve the existing FastAPI backend, API contracts, database schema, authentication, and business logic.
- Reuse current endpoints and components where possible.
- Do not delete or reset user data.
- Do not modify Neon data, apply migrations, or execute modified seed scripts against Neon.
- Do not replace real backend data with mock data.
- Use the installed UI/UX Pro Max skill if available. Do not use 21st.dev.
- Keep the learner dashboard and its existing features working.
- Keep the design accessible, responsive, and performant.

## 8. Implementation and Verification

Implement the redesign directly in the existing project, not merely as a static mockup.

Run the existing checks and tests. Verify admin authorization, learner/admin route separation, country flags, data loading, filters, publishing actions, and responsive layouts.

Report the files changed, actual test results, missing backend capabilities, and anything that still requires my approval.

**Priority:** First establish the separate admin portal and its navigation. Then redesign the overview, language management, course management, and content management to match the reference image.