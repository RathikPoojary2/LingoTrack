### 🌱 LingoTrack — Complete Final MVP

This is the full MVP with all the previously agreed features preserved. The database is now Neon PostgreSQL instead of MongoDB, and the UI must feel like a polished, animated language-learning game with a beautiful dashboard—not a plain educational website.

### 1\. Product Overview

LingoTrack is a gamified language-learning platform that helps users learn a new language through visual vocabulary, sentences, interactive exercises, listening, speaking, revision and rewards.

The core learning journey is:

```text
Learn → Practice → Speak → Revise → Progress
```

The application has two separate experiences:

* Learner application: Learn languages, complete lessons, earn rewards and track learning activity.

* Admin dashboard: Manage users, languages, courses, units, vocabulary, questions and analytics.

### 2\. Final Technology Stack

| Component               | Technology                                    |
| ----------------------- | --------------------------------------------- |
| Frontend                | React.js                                      |
| Backend                 | FastAPI + Python                              |
| Database                | Neon PostgreSQL                               |
| Authentication          | Google Login                                  |
| Dynamic UI translation  | Google Cloud Translation API                  |
| AI speaking practice    | Gemini 3 Live API                             |
| UI and animations       | React, CSS, SVG/Lottie assets                 |
| Audio and illustrations | Application assets                            |
| Database access         | SQLAlchemy or SQLModel with PostgreSQL driver |

The core learning functionality must work independently of Gemini. Google Cloud Translation handles interface translation, while Gemini Live is reserved for real-time speaking practice.

### 3\. Overall Application Architecture

```text
                       LingoTrack
                           │
             ┌─────────────┴─────────────┐
             │                           │
      Learner Application          Admin Dashboard
             │                           │
          React.js                    React.js
             │                           │
             └─────────────┬─────────────┘
                           │
                        FastAPI
                           │
             ┌─────────────┼─────────────┐
             │             │             │
        Neon PostgreSQL   GCP        Gemini 3 Live
             │        Translation       │
             │             │            │
       Users, Courses   Dynamic UI   Speaking Practice
       Progress, etc.  Translation
```

### 4\. Landing Page

The landing page should introduce LingoTrack as a friendly language-learning adventure.

Include:

* LingoTrack logo and mascot.

* A colorful hero illustration.

* A headline such as “Learn a language. Build real skills.”

* A short explanation of the platform.

* Supported learning languages.

* Get Started and Continue with Google buttons.

The design should use a cohesive visual style, rounded cards, soft shadows, illustrations and subtle animations.

Avoid generic corporate dashboard styling on the learner-facing pages.

### 5\. Google Authentication

There is no traditional registration form.

The user selects Continue with Google and authenticates through Google OAuth.

Store the user's Google subject ID, name, email, profile picture and account metadata.

```text
Landing Page
     ↓
Continue with Google
     ↓
New user?
  ↙       ↘
Yes       No
 ↓         ↓
Onboarding Dashboard
```

A first-time user completes onboarding. A returning user who has completed onboarding goes directly to the Dashboard.

The backend must verify the Google identity token, and admin privileges must never be granted merely because a user signed in through Google.

### 6\. Onboarding

The user makes only three choices. There are no registration questions, no assessment quiz and no long onboarding form.

### Step 1 — Interface language

Use the conversational wording:

“I speak…”

Display languages as natural sentences, for example:

* 🇬🇧 I speak English

* 🇮🇳 मैं हिंदी बोलता/बोलती हूँ

* 🇮🇳 ನಾನು ಕನ್ನಡ ಮಾತನಾಡುತ್ತೇನೆ

* 🇮🇳 நான் தமிழ் பேசுகிறேன்

* 🇮🇳 నేను తెలుగు మాట్లాడుతాను

The selected language becomes the user's interface language.

### Step 2 — Learning language

Display the available languages:

* German

* Spanish

* French

* Italian

* Japanese

* English

* Other supported languages

### Same-language restriction

The selected interface language must remain visible in the list but disabled.

For example, if the user chooses English as their interface language, English must not be selectable as their learning language.

| Interface language | Learning language | Allowed |
| ------------------ | ----------------- | ------- |
| English            | German            | Yes     |
| English            | Spanish           | Yes     |
| English            | English           | No      |
| Kannada            | German            | Yes     |
| Kannada            | Kannada           | No      |
| Hindi              | English           | Yes     |

React should disable the matching option, and FastAPI must enforce the same validation on the server.

### Step 3 — Recommended level

Show a simple recommendation:

Beginner — A1

“Start with the basics and build a strong foundation.”

The user clicks Continue. No placement test is required in the MVP.

### Step 4 — Onboarding completion

Show a short celebratory screen with the selected language, a friendly illustration and a Start Learning button.

### 7\. Dynamic UI Translation

Google Cloud Translation API translates the application interface based on the user's selected interface language.

Examples of translatable UI elements:

* Dashboard

* Learn

* Practice

* Revision

* Vocabulary

* Settings

* Continue Learning

* Check Answer

* Correct

* Try Again

* Complete

* Unit Complete

The translation flow is:

```text
User chooses Kannada
        ↓
React requests UI translations
        ↓
FastAPI checks cached translations
        ↓
Google Cloud Translation API
        ↓
Cache translated strings
        ↓
React displays Kannada UI
```

Important implementation requirements:

* Cache repeated UI translations.

* Avoid sending every label to the API on every render.

* Provide a fallback language if translation fails.

* Keep learning-language content separate from interface translation.

* Do not translate a German word being taught into another German word accidentally.

The meaning of each learning word should be stored with its appropriate interface-language translation or retrieved through a controlled translation process.

### 8\. User Dashboard — Game-Like Home Screen

The Dashboard should be one of the most visually polished parts of LingoTrack.

It should feel like returning to a game world where the learner has an adventure to continue.

### Dashboard components

A. Personalized welcome

* User's profile picture or avatar.

* Greeting translated into the selected interface language.

* Current learning language and level.

* Friendly mascot.

B. Game statistics

* XP earned.

* Current daily streak.

* Daily learning goal.

* Overall course progress.

C. Continue Learning card

A prominent card showing the current section, current unit, completion percentage and a Continue Learning button.

D. Learning path preview

Show the next few units with illustrated nodes, completed checkpoints and locked content.

E. Revision reminder

Display the number of words or topics due for revision, with a Start Revision action.

F. Quick activities

Provide shortcuts to Practice, Vocabulary and Speaking Practice.

G. Achievements

Show recently earned badges and progress toward the next achievement.

### Visual direction

Use:

* A consistent LingoTrack mascot.

* Illustrated backgrounds and lesson thumbnails.

* Rounded cards and expressive icons.

* Smooth transitions and micro-animations.

* Animated XP counters and progress bars.

* Confetti or a celebration animation after milestones.

* Responsive layouts for mobile and desktop.

The dashboard must show real values retrieved from FastAPI, not permanently hardcoded statistics.

### 9\. Learner Sidebar

The final sidebar is:

```text
🌱 LingoTrack

🏠 Dashboard
📚 Learn
✍️ Practice
🔄 Revision
📖 Vocabulary
⚙️ Settings
🚪 Logout
```

There is no separate Progress sidebar item because the Dashboard already displays the learner's overall progress.

### 10\. Learn — Main Learning Path

The Learn page uses a Duolingo-inspired, illustrated course path with sections, units, checkpoints, locked/unlocked states and progress indicators.

Sections represent broad learning themes. Units inside each section develop specific communication goals.

### Section 1 — Foundation

Goal: Learn the basics needed for simple communication.

* Greetings

* Introductions

* People and Family

* Numbers and Basic Information

* Things Around You

### Section 2 — Everyday Life

Goal: Talk about familiar people, places and routines.

* Food and Drinks

* At Home

* Daily Routine

* Time and Dates

* Shopping

### Section 3 — Communication

Goal: Understand and participate in simple conversations.

* Asking Questions

* Likes and Preferences

* Making Plans

* Weather

* Simple Conversations

### Section 4 — Travel

Goal: Communicate in common travel situations.

* Transportation

* Airport

* Hotel

* Restaurant

* Asking for Directions

### Section 5 — Work and Real Life

Goal: Use the language in practical professional situations.

* Workplace

* Common Work Phrases

* Meetings

* Talking About Your Job

* Job Interview Basics

These are proposed LingoTrack course units, not a claim that they are Duolingo's exact course contents.

### Learning-path design

Each unit should have:

* A unique illustration or sticker.

* A clear unit title and learning goal.

* A circular lesson node or illustrated checkpoint.

* Completed, current and locked states.

* Progress indicators.

* Small milestone rewards.

* A celebration animation when completed.

### 11\. Structure Inside Every Unit

Every unit uses a consistent learning sequence:

```text
Unit Introduction
       ↓
Visual Vocabulary
       ↓
Listening / Pronunciation
       ↓
Sentence Examples
       ↓
Interactive Exercises
       ↓
Unit Challenge
       ↓
Results and Rewards
       ↓
Unlock Next Unit
```

Real-life conversation scenarios can be added as a later enhancement, particularly when integrating Gemini Live.

### Part 1 — Visual vocabulary

Teach approximately 5–10 words per unit.

For a Family unit:

* Vater — Father

* Mutter — Mother

* Bruder — Brother

* Schwester — Sister

* Familie — Family

Each word should have an illustration, pronunciation, meaning and audio where available.

### Part 2 — Listening and pronunciation

Allow users to hear words and sentences through audio playback.

Examples:

* Listen and identify a word.

* Select the image matching an audio clip.

* Repeat a word aloud.

* Recognize the difference between similar-sounding words.

### Part 3 — Sentences

Reuse words learned earlier.

Examples:

* Das ist mein Vater. — This is my father.

* Das ist meine Familie. — This is my family.

Introduce grammar through contextual examples instead of long, text-heavy explanations.

### 12\. Interactive Exercises — Not Plain MCQs

The user experience must prioritize visual, hands-on interactions.

### A. Drag-and-drop sentence building

The learner drags word tiles into the answer area.

Example:

Translate: `Ich trinke Wasser.`

Available tiles:

`I` · `drink` · `water` · `eat`

The learner arranges:

`I` → `drink` → `water`

Then selects Check.

### B. Image selection

Display several illustrated objects. The learner selects the image matching the word being taught.

Example: `Auto` → select the car illustration.

### C. Matching pairs

Match German vocabulary with meanings or illustrations.

Examples:

* Familie ↔ Family

* Auto ↔ Car

* Haus ↔ House

* Hund ↔ Dog

### D. Sentence ordering

Display shuffled word tiles and let the learner arrange them into a correct sentence.

Example:

`[mein] [Auto] [Das] [ist]`

Expected answer:

`Das ist mein Auto.`

### E. Fill in the blank

Use draggable word tiles rather than a plain text input wherever appropriate.

Example:

`Ich ___ Student.`

Tiles: `bin`, `bist`, `sind`, `ist`

### F. Listening

Play audio and ask the learner to select the corresponding word, sentence or illustration.

### G. Multiple choice

Retain multiple choice where it is appropriate, but don't use it for every exercise.

### H. Speaking

Let learners speak a phrase or participate in a conversation. Gemini Live can be used for conversational practice in the speaking feature.

### Interaction requirements

* Drag-and-drop must work on touchscreens as well as desktop.

* Provide a tap-to-select alternative for accessibility.

* Clearly highlight selected and placed tiles.

* Validate answers on the backend where needed.

* Save attempts and results.

* Give immediate feedback without forcing unnecessary page reloads.

### 13\. Feedback and Animations

Correct answers should trigger a small celebration, mascot reaction, positive message and XP animation.

Wrong answers should produce encouraging feedback, explain the correct answer and allow the learner to try again.

Example:

Correct answer

* Character celebrates.

* “Excellent!”

* +10 XP animation.

* Continue button.

Incorrect answer

* Gentle character reaction.

* “Almost! Let's try again.”

* Show the correct arrangement and meaning.

* Try Again or Continue.

At the end of a unit, show a larger celebration with earned XP, accuracy, achievements and the next available unit.

Animations should be smooth, consistent and purposeful. Provide reduced-motion support for accessibility.

### 14\. Unit Challenge and Unlocking

At the end of a unit, provide a short challenge covering the content learned.

Example:

```text
UNIT CHALLENGE

Vocabulary       ✓
Sentences        ✓
Listening        ✓
Translation      ✓
Matching         ✓

Score: 8 / 10

+50 XP

[ Continue ]
```

The backend records the score and updates the learner's progress.

Unlock the next unit when the defined completion requirement is met. The admin should be able to configure the pass threshold rather than relying on a hardcoded value.

### 15\. Practice

Practice is separate from the structured Learn path.

It includes:

* Vocabulary practice.

* Grammar practice.

* Translation practice.

* Mixed practice.

* Speaking practice.

Users can select a practice category and complete additional exercises without following the course sequence.

Gemini 3 Live powers the optional speaking/conversation experience; ordinary practice continues to work without Gemini.

### 16\. Revision

Revision uses the learner's stored performance to prioritize material that needs additional practice.

For example:

```text
REVISION

Familie       Needs review
Schwester     Needs review
Auto          Review soon
Haus          Review soon

[ Start Revision ]
```

Revision may consider:

* Incorrect attempts.

* Number of attempts.

* Recent accuracy.

* Last reviewed date.

* Mastery status.

The system should avoid repeatedly showing only the same mistakes. Review priorities should update after each revision session.

Revision reuses the interactive exercise types already used in Learn.

### 17\. Vocabulary

The Vocabulary page contains a searchable list of words the learner has encountered.

Categories:

* Mastered.

* Learning.

* Needs Review.

Each entry can display:

* Learning-language word.

* Interface-language meaning.

* Pronunciation.

* Audio.

* Example sentence.

* Mastery status.

Vocabulary status should be calculated from stored learning activity rather than manually hardcoded.

### 18\. Settings

The Settings page contains:

* Interface language.

* Learning language.

* Current level.

* Daily learning goal.

* Notifications preference.

* Google account information.

* Logout.

If the user changes their interface language, React should update the UI translation. If they attempt to select the same interface and learning language, the application must reject the change.

Changing the learning language should be handled carefully so that existing progress is preserved for the original course.

### 19\. Gemini 3 Live — Speaking Practice

Gemini Live is an optional AI-powered feature.

Example conversation:

Scenario: Restaurant

Gemini: “Guten Tag! Was möchten Sie bestellen?”

Learner: “Ich möchte Wasser, bitte.”

Gemini responds naturally and continues the conversation.

Potential capabilities:

* Real-time spoken conversations.

* Guided role-play.

* Conversation practice at the learner's level.

* Contextual hints.

* Explanations of useful phrases.

* Encouraging feedback.

Use a secure backend/token flow appropriate for Gemini Live. Never expose a permanent API key in the React application.

The regular Learn, Practice, Revision, Vocabulary and Admin features must remain functional even if Gemini is unavailable.

### 20\. Separate Admin Dashboard

The Admin Dashboard is a separate, role-protected experience, not another item in the learner's sidebar.

### Admin sidebar

```text
LingoTrack Admin

📊 Dashboard
👥 Users
🌐 Languages
📚 Courses
❓ Questions
📈 Analytics
⚙️ Settings
🚪 Logout
```

### Admin overview

Display live platform metrics, such as:

* Total users.

* Active users.

* Supported languages.

* Courses and units.

* Vocabulary items.

* Published questions.

Include charts for sign-ups, user activity, popular learning languages and course completion.

Use a professional admin design with consistent colors, clear charts, filters, tables and responsive layouts. The game-like visuals belong primarily in the learner application; the admin dashboard should prioritize clarity.

### User management

Admin can search users and view:

* Name and email.

* Interface language.

* Learning language.

* Current level.

* XP and streak.

* Account status.

* Join date.

* Last active date.

* Learning progress.

Admin can manage account status according to permissions.

### Language management

Admin can manage supported languages and the languages available for learning.

### Course management

Admin can create and edit:

* Courses.

* Sections.

* Units.

* Vocabulary.

* Sentences.

* Illustrations and audio references.

* Learning objectives.

* Completion requirements.

### Question management

Admin can create and edit:

* Drag-and-drop exercises.

* Matching exercises.

* Translation exercises.

* Sentence ordering.

* Image selection.

* Listening exercises.

* Fill-in-the-blank questions.

* Multiple-choice questions where appropriate.

Each exercise should have its correct answer, explanation, difficulty, unit assignment and any required media references.

### Analytics

Display aggregated metrics for:

* New users.

* Active users.

* Popular languages.

* Unit completion.

* Practice sessions.

* Exercise performance.

Admin analytics should be derived from actual stored data, not sample numbers.

### 21\. Neon PostgreSQL Database Design

Neon is PostgreSQL, so the database should use relational tables, foreign keys, constraints and indexes.

| Table                   | Purpose                                                     |
| ----------------------- | ----------------------------------------------------------- |
| users                   | Google identity, profile, role and account status           |
| languages               | Supported languages                                         |
| user_learning_settings  | Interface language, learning language, level and daily goal |
| courses                 | Language courses and levels                                 |
| sections                | Course sections                                             |
| units                   | Learning units                                              |
| vocabulary              | Words and pronunciation metadata                            |
| vocabulary_translations | Word meanings by interface language                         |
| sentences               | Example sentences and translations                          |
| questions               | Exercise definitions                                        |
| question_options        | Answer options and draggable word tiles                     |
| user_progress           | Unit completion, scores and XP                              |
| user_attempts           | Individual exercise attempts                                |
| user_vocabulary         | Mastery and review state                                    |
| learning_sessions       | Learning activity                                           |
| achievements            | Achievement definitions                                     |
| user_achievements       | Earned achievements                                         |
| translation_cache       | Cached UI translations, if stored in PostgreSQL             |

### Main data relationships

```text
Languages
    ↓
Courses
    ↓
Sections
    ↓
Units
 ├── Vocabulary
 ├── Sentences
 └── Questions
        ↓
   User Attempts
        ↓
 User Progress / Revision
        ↓
 Achievements
```

### Important database rules

* Enforce unique user identity using Google's stable subject ID.

* Store password credentials only if another authentication method is later introduced; Google Login alone does not require a local password.

* Use foreign keys for relational consistency.

* Store timestamps in a consistent timezone.

* Add indexes for frequently queried users, units, attempts and progress.

* Store API credentials in server-side environment variables or a secrets manager, never in database records accessible to learners.

* Use a Neon connection pooler appropriately for serverless connections.

### 22\. FastAPI API Endpoints

The backend should provide APIs for the learner application and the admin dashboard.

| Area             | Example endpoints                                  |
| ---------------- | -------------------------------------------------- |
| Authentication   | POST /auth/google, GET /auth/me                    |
| Languages        | GET /languages                                     |
| Onboarding       | POST /onboarding, PUT /onboarding/languages        |
| Dashboard        | GET /dashboard                                     |
| Courses          | GET /courses, GET /courses/{id}                    |
| Sections         | GET /sections, GET /sections/{id}                  |
| Units            | GET /units/{id}                                    |
| Vocabulary       | GET /vocabulary                                    |
| Sentences        | GET /sentences                                     |
| Questions        | GET /units/{id}/questions                          |
| Attempts         | POST /attempts                                     |
| Progress         | GET /progress                                      |
| Revision         | GET /revision, POST /revision/sessions             |
| Practice         | GET /practice, POST /practice/sessions             |
| Speaking         | POST /speaking/session                             |
| UI translation   | POST /translations                                 |
| Admin users      | GET /admin/users, GET /admin/users/{id}            |
| Admin courses    | POST /admin/courses, PUT /admin/courses/{id}       |
| Admin units      | POST /admin/units, PUT /admin/units/{id}           |
| Admin vocabulary | POST /admin/vocabulary, PUT /admin/vocabulary/{id} |
| Admin questions  | POST /admin/questions, PUT /admin/questions/{id}   |
| Admin analytics  | GET /admin/analytics                               |

These are the planned endpoint responsibilities; exact schemas and methods should be finalized during implementation.

### 23\. Security and Reliability

The MVP must include:

* Server-side Google token verification.

* Protected learner and admin routes.

* Server-side role checks for every admin endpoint.

* Validation of language selection in both React and FastAPI.

* Request validation using Pydantic.

* Environment-based secret management.

* Rate limiting for costly external API calls.

* Translation caching and fallback handling.

* Error handling when GCP or Gemini is unavailable.

* Database connection management and migrations.

* Input validation for exercise submissions.

* Protection against exposing correct answers before an exercise is submitted.

For Google Cloud Translation and Gemini, monitor usage and costs. These services should be integrated only where they add value.

### 24\. Final Architecture

```text
                           LingoTrack
                               │
                 ┌─────────────┴─────────────┐
                 │                           │
          Learner Application           Admin Dashboard
                 │                           │
              React.js                    React.js
                 │                           │
                 └─────────────┬─────────────┘
                               │
                            FastAPI
                               │
                  ┌────────────┼────────────┐
                  │            │            │
             Neon PostgreSQL  GCP       Gemini 3 Live
                  │        Translation        │
                  │            │         Speaking Practice
             Users/Courses  Dynamic UI
             Progress/
             Questions
```

### 25\. Complete Learner Journey

```text
Landing Page
    ↓
Continue with Google
    ↓
Choose interface language
    ↓
Choose learning language
    ↓
Beginner recommended
    ↓
Onboarding complete
    ↓
Beautiful Dashboard
    ↓
Illustrated Learn Path
    ↓
Section → Unit
    ↓
Visual Vocabulary
    ↓
Listening / Pronunciation
    ↓
Sentences
    ↓
Interactive Exercises
    ├── Drag & Drop
    ├── Word Tiles
    ├── Matching
    ├── Image Selection
    ├── Listening
    ├── Fill in the Blank
    └── Speaking
    ↓
Unit Challenge
    ↓
XP + Achievements + Celebration
    ↓
Unlock Next Unit
```

The learner can also open Practice, Revision, Vocabulary and Settings from the sidebar.

The Admin Dashboard independently manages users, languages, courses, content, questions and analytics.

### Final MVP definition

LingoTrack is a game-like language-learning platform built with React, FastAPI and Neon PostgreSQL. It uses Google Login, Google Cloud Translation for dynamic interface localization and Gemini 3 Live for optional speaking practice. The learner experience includes a beautiful game-style Dashboard, an illustrated course path, vocabulary, sentences, interactive drag-and-drop exercises, listening, rewards, Practice, Revision and Vocabulary. A separate role-protected Admin Dashboard manages users and all learning content.

The visual requirement is fundamental: the learner application should feel like an engaging language-learning adventure—with a polished dashboard, consistent illustrations, meaningful animations and hands-on exercises—not a plain website made of text and four-option questions.


