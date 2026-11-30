# LingoTrack design system: Fantasy Adventure World

Designed with the UI/UX Pro Max skill (`../.claude/skills/ui-ux-pro-max`) as the only design guidance. No 21st.dev code, templates or
components; no third-party characters. Lumo, all scenery and icons are original SVG (icons from the open-source Lucide set).

## Direction
A bright, illustrated fantasy world, not a night theme: luminous sky with drifting clouds behind everything, floating islands, castles,
waterfalls, a glowing portal, winding paths. Readable content always sits on warm-cream or lavender surfaces.

| Token | Hex | Use |
| --- | --- | --- |
| Magic violet | `#7560d9` | primary brand, portals, selection |
| Sky blue | `#73c9f2` | sky, atmosphere |
| Enchanted mint | `#73d6a1` | success, growth, progress |
| Coral | `#ff927e` | Lumo accents, highlights |
| Golden sun | `#ffe18a` | XP, primary buttons, stars |
| Deep indigo | `#29264f` | text, outlines, hard shadows |
| Warm cream / lavender mist | `#fff6e7` / `#eae5ff` | cards / panels |

Style: soft 3D (gradient buttons with a hard indigo base, 3px outlines, offset shadows, glossy highlights). Fredoka + Nunito; Baloo 2 and
Noto Sans Devanagari load only when Hindi is shown.

## World and destinations (decoration only)
`src/ui/worlds.tsx`: `HeroWorld` (landing: pointer parallax on fine pointers only, static for reduced motion/touch), `RegionScene`
(cloudhaven, woods, library, village, portal, caverns, treasure), `Sparkles`. Section slug picks the scene; unknown sections get the portal.
Whispering Woods = Foundation, Crystal Library = Everyday Life (also Revision/Vocabulary banners), Conversation Village = Out and About,
Echo Caverns = Speaking, Treasure hall = Achievements, portal = Practice. Rune Workshop and Sky Castle are shown on the dashboard as
dashed "Coming later" places: not links, nothing unlockable. Course availability, order and lock state always come from the backend.

## Lumo
One character, ten states: idle, greeting, teaching, listening, thinking, correct, incorrect, celebrate (lesson complete), achievement, loading
(small magic orbit; used instead of a spinner), plus speaking and sleep. Brow rune, sprout, scarf-cape, star wand.

## Screens
- **Landing**: full hero world, cream copy panel, "Start Your Adventure" / "Try a Mini Quest" (real local sample lesson, no backend writes),
  language preview from `GET /languages`, adventure map preview, features.
- **Dashboard**: continue panel, "Your world" island map built from `GET /courses/{id}` (locked = hidden in clouds, available = glowing,
  in progress = pulsing, completed = check, recommended = coral ring + Lumo). Under 760px it becomes a vertical region list. Stats, daily goal,
  revision, achievements use dashboard API values.
- **Learn**: three regions with banners and a winding trail. **Lesson**: stage tracker, regional banner, Lumo teaching/greeting, rune-table
  sentence builder, matching with connectors, Say-it speaking drill (practice only, see README).
- **Achievements reveal**: after a lesson/practice, the app re-reads `GET /achievements`; badges newly confirmed by the server open a dialog
  (burst, glowing badge, Lumo, server-confirmed XP, Continue). The baseline moves forward on every check so a badge is celebrated once.

## Accessibility and motion
WCAG 2.1 A/AA axe scans pass on all learner and admin screens in the browser run. 44px targets, visible focus, skip links, `aria-live`
feedback, drag alternatives (tap) everywhere, reduced-motion switches off drift, bob, parallax, sparkles and confetti (global rule).

## Rendering approach (what is 3D and what is not)
| Element | Technique |
| --- | --- |
| Landing hero, dashboard world, region banners, activity strips, Lumo (SVG) | **Animated 2.5D**: layered SVG artwork with soft-3D shading, clouds at different speeds, bobbing islands, animated waterfalls, glow pulses, pointer parallax (fine pointers only) |
| Lumo (2D), scenery, badges | **3D-style artwork**: flat SVG shaded to look rounded; not interactive 3D |
| Crystal in the achievement reveal and the Revision banner; small Lumo in the Achievements hall | **Real-time 3D**: three.js geometry, lights and per-frame animation through React Three Fiber (`src/ui/three/`) |

Real 3D is limited to those showcases and is lazy loaded (its own ~240 kB gzip chunk, fetched only on Achievements, Revision and the reveal).
`Showcase3D` picks the renderer at runtime: no WebGL, data saver, <=2 GB memory or <=2 cores, a failed context or a render error all fall back to
labelled SVG art (`data-renderer="svg"`); `data-renderer="webgl"` means a real canvas is on screen. Reduced motion draws a still 3D frame on demand.
Decision: no 3D engine on the landing page, the map or lessons: it would cost load time and battery for no learning benefit.

## Dashboard world and destinations
One island per course section with its own landmark (woods, library, village; unknown sections get a portal), quest portals placed over the islands,
a winding path, Lumo on the recommended stop, two faded far lands (Rune Workshop, Sky Castle) that are labelled "Coming later" and not interactive.
Selecting a stop opens an inspector (title, status, goal) with an Enter button only for stops the server reports as open. Below 760 px the same stops
form a vertical region list. Lessons show an activity environment strip (rune workshop for sentence building/ordering/fill, echo caverns for
listening, crystal library for matching, woods for choice).

## Update: the dashboard world is real-time 3D (frontend-3d.md)
The dashboard map (`features/app/WorldMap.tsx`) now renders a procedural three.js world through React Three Fiber and drei when WebGL is
available (`src/ui/three/world/`): layout.ts (pure, unit-tested placement of islands and portals from the server course tree), scenery.tsx
(floating islands, forests, houses, library, a grand castle, rope bridges, waterfalls, drifting clouds, glowing path with travelling lights),
Portal.tsx (clickable glowing portals: green completed, purple in progress, golden available, faded blue locked behind cloud puffs; the
recommended one pulses, has an arrow and a 3D Lumo beside it), World3D.tsx (canvas, lights, soft shadows, fog, sparkles, orbit controls).
No model files or textures: everything is primitive geometry. Real accessible HTML buttons are projected over each portal (keyboard and screen
readers), the same stops are listed below the canvas, and the inspector decides entry from the server status: clicking a portal selects it,
clicking a selected open portal again enters its real unit route, locked portals never navigate. Without WebGL (or on error / context loss) the
earlier 2.5D SVG world is shown automatically. Rendering pauses off screen or in a hidden tab and runs on demand for reduced motion; touch
devices keep native scrolling (no orbit drag). The 3D code is one lazy chunk (about 240 kB gzip, three + drei), loaded only on the dashboard,
Achievements, Revision and the reveal.

## Speaking Adventure (speaking-redesign.md)
`/app/speaking` is a 3D restaurant on a floating island built in code with three.js, React Three Fiber and drei
(`features/speaking/RestaurantScene.tsx`, lazy, no model files): wooden deck and pergola with vines, checkered tables, glowing flickering
lanterns, chalkboards, a counter with a menu, castle and tree islands, waterfalls, drifting clouds, warm sunlight with soft shadows, a blue 3D
Lumo and a procedural waiter. Camera sways gently with fine-pointer parallax. The scene reacts only to REAL session events (tutor audio playing,
microphone hearing speech, session open): the waiter nods, gestures and moves his mouth while tutor audio plays, Lumo waves and glows, a ring
shows the live microphone. Controls and text are real DOM above the canvas: title, language and level chip (links to Settings), scenario select,
four-step progress (Listen, Speak, Respond, Complete driven by events), the scenario sign, the tutor's latest caption as a speech bubble, a
waveform fed by the real microphone stream, Start speaking / End, a readiness indicator, privacy details and "Try saying" phrases taken from the
learner's own open café/conversation unit (tap to hear them with the device voice; nothing is sent to the session). The learner is only
prompted "Your turn" after the tutor audio has finished. No WebGL (or limited device) shows a flat illustrated scene with the same controls.

## Admin Portal (speaking-redesign.md, second version)
The admin area is a separate shell (`features/admin/AdminLayout.tsx`, `styles/admin.css`): navy sidebar with gold highlights and an animated Lumo, its
own routes under `/admin`, still guarded by the existing `RequireAuth` + `RequireAdmin` and re-authorised by the server on every call. Learner pages
never render it. Routes: `/admin` (dashboard), `/admin/users`, `/admin/languages`, `/admin/courses` (`/admin/content` redirects here),
`/admin/content/units`, `/admin/questions`, `/admin/vocabulary`, `/admin/analytics`, `/admin/activity`, `/admin/settings`.
- **Dashboard**: a procedural 3D kingdom (one floating island and castle per real course; an unpublished course sits under a cloud; real HTML
  pins with flag, language and publication status are projected onto the islands; SVG fallback without WebGL and on phones), a glass stat ribbon
  from `GET /admin/overview`, user growth and active learners by language from `GET /admin/analytics`, languages overview, content status donut,
  course progress, recent users (`GET /admin/users`).
- **Flags**: SVG flags (emoji flags do not render on Windows) with explicit language-to-country metadata in `features/admin/flags.tsx`: each language
  has a primary country and others where it is widely spoken (English: UK, US, India, Canada; Spanish: Spain, Mexico, Argentina; ...). The language name
  is always printed beside the flags and flags are `aria-hidden`.
- **Languages** shows interface vs learning, and per learning language: no course / draft / partly / fully published with unit and question
  completeness computed from the real course trees.
- **Not available from the backend (shown honestly, nothing faked)**: a platform activity event feed, global platform settings, announcements,
  a global vocabulary search endpoint (the vocabulary page loads per-unit lists), and a language filter on `GET /admin/questions` (the questions
  page merges per-unit queries for a chosen language).
