LingoTrack Speaking — Sky Kingdom Visual Redesign

Redesign the existing LingoTrack Speaking section to achieve a cohesive, premium fantasy adventure aesthetic.

IMPORTANT: The existing Speaking functionality is already implemented. This task is primarily a UI/UX redesign.

Do not rebuild the Speaking feature or replace its existing business logic.

1. Current problem

The Speaking section currently has:

- A blue sky and clouds background.
- Plain white rectangular cards.
- Basic pill-style navigation.
- Emoji-like character illustrations.
- Standard buttons.
- Large empty background areas.
- Generic dashboard-style layouts.

The background and components do not feel visually connected.

The goal is to make every component feel as though it belongs to the same fantasy adventure world.

2. Design direction

Theme: SKY KINGDOM — FLOATING FANTASY ADVENTURE.

Retain the existing blue-sky and cloud visual identity.

Create a cohesive design language with:

- Floating glass panels.
- Magical glowing accents.
- Floating island environments.
- Subtle depth and layered surfaces.
- Soft shadows.
- Rounded, polished components.
- Premium typography.
- Consistent illustrated fantasy characters.
- Smooth, restrained animations.

The experience should resemble a premium adventure game interface, not an ordinary SaaS dashboard.

3. Design system

Use these base colours:

- Deep sky: #123B70
- Sky blue: #38A9D6
- Magic teal: #42D6C2
- Cloud white: #EAF7FF
- Quest gold: #F5D58A
- Ink navy: #243C5A

Define reusable design tokens and components.

Cards

Replace plain white cards with translucent glass surfaces.

Suggested styling:

- White/blue translucent backgrounds.
- Subtle backdrop blur.
- Soft blue shadows.
- Fine translucent borders.
- Layered gradients.
- Consistent corner radius.
- Consistent padding.
- Hover elevation.
- Subtle teal glow on interactive elements.

Avoid excessive blur or opacity that reduces readability.

Navigation

Redesign the Speaking navigation:

- Adventure Map.
- Free Conversation.
- Guided Quests.
- Speaking Journal.
- Character Collection.

Use a floating glass navigation container.

The active tab should have a distinct teal/blue glowing treatment.

Keep navigation accessible and responsive.

Typography

Create a clear hierarchy:

- Large, bold section headings.
- Medium-weight card titles.
- Readable descriptions.
- Compact metadata.
- Consistent typography across all five sections.

Avoid using oversized headings that waste vertical space.

4. Adventure Map redesign

This page must feel like a real fantasy world map.

Replace the current floating rectangular location cards with a more immersive map composition.

Locations:

1. Whispering Village.
2. Traveller's Harbour.
3. Royal Academy.
4. Enchanted Forest.
5. Dragon's Citadel.

Requirements:

- Use floating islands or visually distinct landmark environments.
- Connect islands with dotted or glowing magical paths.
- Add distinct location illustrations.
- Add quest markers and progress indicators.
- Provide hover and selection animations.
- Use glass information panels when selecting a location.
- Retain the existing location and quest navigation behavior.

Avoid a huge empty sky background.

The map should use the available screen space effectively.

5. Guided Quests redesign

Transform the existing quest cards into premium fantasy mission cards.

Each card should show:

- Character illustration.
- Quest name.
- Difficulty.
- Scenario description.
- Objectives.
- XP reward.
- Start Quest action.

Use subtle variations in colour and illustration based on quest type.

The quest cards should feel like game missions, not generic dashboard cards.

Retain all existing quest functionality and data.

6. Character Collection redesign

Replace the current emoji-like avatars with consistent, attractive fantasy character artwork.

Characters:

- Merchant Mira.
- Elder Orion.
- Traveller Aria.
- Captain Rowan.

Each card should contain:

- Character artwork.
- Name.
- Role.
- Personality.
- Suitable difficulty.
- Existing voice/language information where available.
- Talk to Character action.

Use the same visual illustration style for every character.

Do not create mismatched images or use random stock images.

If actual assets are unavailable, create cohesive CSS/illustration-based placeholders that can be replaced later.

Preserve character IDs, selection logic and Gemini Live integration.

7. Speaking Journal redesign

Make the Journal feel like an explorer's journal.

Display:

- Previous sessions.
- Character.
- Conversation type.
- Learning language.
- Duration.
- Session date.
- Available feedback.
- Corrections and vocabulary.

Use timeline-style layouts and compact glass cards.

Create a beautiful empty state with an adventure illustration and a Start Speaking action.

Do not invent session history or performance metrics.

8. Free Conversation and Guided Quest screens

Ensure that both screens use the same Sky Kingdom design language.

For the active speaking screen:

- Prominent character artwork.
- Clear conversation status.
- Actual audio-reactive waveform.
- Microphone controls.
- End session control.
- Captions.
- Hint and translation controls.
- Current quest objective when applicable.

Character animations must reflect real audio/session state.

Do not introduce fake waveform activity.

Preserve the existing Gemini Live session lifecycle, audio streaming and error handling.

9. Layout and responsiveness

The existing application has a sidebar.

Do not redesign or break the global sidebar unnecessarily.

The Speaking content should:

- Use the available content width effectively.
- Avoid unnecessary scrolling.
- Have balanced spacing.
- Work on desktop, tablet and mobile.
- Adapt card grids to smaller screens.
- Keep important actions visible.
- Avoid overlapping floating elements.

Make sure the background does not make text difficult to read.

10. Animation and performance

Use restrained animation:

- Floating island movement.
- Subtle cloud movement.
- Hover elevation.
- Glowing quest markers.
- Smooth tab transitions.
- Character idle animation.

Respect prefers-reduced-motion.

Do not introduce heavy 3D engines or unnecessary dependencies.

Provide a lightweight fallback for low-performance devices.

11. Strict preservation requirements

Do not modify:

- Gemini Live integration.
- Backend APIs.
- Database schemas.
- XP calculations.
- Quest completion logic.
- Session persistence.
- Authentication.
- Language selection.
- Speaking business logic.

Do not introduce fake data.

Reuse existing components and data.

Do not change unrelated pages.

12. Implementation process

1. Inspect the existing Speaking components and styles.
2. Identify the shared background, cards, navigation and typography.
3. Identify the five Speaking sections.
4. Create reusable Sky Kingdom design tokens and components.
5. Redesign each section consistently.
6. Test desktop and mobile layouts.
7. Check all existing buttons, navigation and session actions.
8. Run existing frontend tests and lint/type checks.
9. Fix regressions introduced by the redesign.

Do not stop after creating a design proposal. Implement the redesign.

13. Final quality criteria

The finished UI should feel like one coherent fantasy adventure world.

A user should never feel that:

- The background belongs to a game but the cards belong to a dashboard.
- The characters belong to different illustration styles.
- The navigation belongs to a separate application.
- Some Speaking pages have a completely different visual language.

All five Speaking sections must share one consistent Sky Kingdom identity.

At the end, report the files changed, tests executed and any remaining visual limitations.





