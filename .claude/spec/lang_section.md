# LingoTrack Languages Page — Interactive Language Discovery Redesign

Redesign the existing `/app/languages` page.

I have attached a screenshot of the current implementation.

The current page uses two columns of plain rectangular text boxes for:
- I speak...
- I want to learn...

I want a visually rich, interactive language-selection experience instead of these basic boxes.

## 1. Design direction

Create a premium "Language Discovery Gallery".

Visual style:
- Immersive 3D destination artwork.
- Rich illustrated landmark environments.
- Soft gradients.
- Rounded cards.
- Layered depth and shadows.
- Subtle hover animations.
- Smooth selection transitions.
- Consistent Sky Kingdom visual identity from the Speaking section.

Do not make it look like a standard settings form or admin dashboard.

## 2. Native language section — I speak

Create an attractive horizontal language selector.

Each language tile should show:
- Regional visual artwork or landmark.
- Language name.
- Native script.
- Flag or appropriate visual identity.
- Clear selected state.

Interactions:
- Hover zoom.
- Selected border glow.
- Smooth selection animation.
- Search and filtering if useful.

The selected native/interface language must remain compatible with existing application onboarding and language settings.

## 3. Learning language section — I want to learn

Make this the main visual attraction.

Create a responsive gallery of large language destination cards.

Each card should include:
- High-quality 3D destination artwork.
- Language name.
- Native script.
- Country or regional association where appropriate.
- Lessons availability.
- Speaking capability indicator.
- Beginner content availability.
- Selection action.

Use the actual existing language catalogue.

Include all supported Indian regional and international learning languages.

Do not hardcode a new language list that conflicts with the backend.

## 4. Interactive behaviour

Implement:
- Live language search.
- All / Indian / International filters.
- Selected-language visual state.
- Animated card selection.
- Expanded language preview.
- Clear confirmation action.

When a language is selected, show a larger preview with:
- Language name and native script.
- Short introduction.
- Available learning content.
- Speaking availability.
- Recommended beginner path.

Do not display features as available unless they are actually supported.

## 5. Selection rules

Preserve the distinction between:
- Interface/native language.
- Learning language.

Do not allow users to select the same language for both.

Use the existing language IDs, API contracts and backend validation.

Preserve existing user progress when switching learning languages.

Do not reset the user's XP, vocabulary or previous course progress.

## 6. Visual assets

Use genuine, high-quality 3D-generated destination artwork where image generation is available.

Do not use:
- Emoji-only cards.
- Plain text boxes.
- Flat flag-only cards.
- Random external image URLs.
- Generic stock thumbnails.

Keep image style, lighting, perspective and visual quality consistent.

Save generated images locally and use appropriate image fallbacks.

## 7. Responsive layout

- Desktop: visually rich multi-column gallery.
- Tablet: adaptive grid.
- Mobile: swipeable language cards or compact grid.
- Keep search and filters easy to access.
- Avoid excessive vertical scrolling.

## 8. Preserve existing functionality

Do not break:
- Existing language APIs.
- Authentication.
- Onboarding.
- Interface language configuration.
- Learning language configuration.
- Gemini Live language selection.
- Speaking and lesson functionality.
- Existing progress and course data.

Inspect the current implementation before changing it.

Do not modify unrelated pages, database schemas or migrations.

## 9. Implementation

Do not stop at a design proposal.

Implement the redesign in the existing Languages page.

Run frontend tests, lint and type checks.

Verify selecting a language updates the existing backend state correctly.

Report the files changed, assets generated and actual test results.