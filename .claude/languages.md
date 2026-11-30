Expand LingoTrack's learning-language catalogue to support Indian regional languages and more international languages.

Important: These must be actual **languages users can choose to learn**, not merely interface translation options.

Add the following Indian languages:
Kannada, Hindi, Tamil, Telugu, Malayalam, Bengali, Marathi, Gujarati, Punjabi, Odia, Urdu, Assamese, Sanskrit and Konkani.

Add these international languages if not already supported:
English, German, Spanish, French, Italian, Japanese, Korean, Chinese (Mandarin), Portuguese, Arabic and Russian.

Implementation requirements:

1. Inspect the existing language catalogue, database schema, seed data, onboarding flow, language selection UI, lesson delivery, speaking practice and AI integrations before making changes.
2. Preserve existing language IDs and user learning preferences. Do not create duplicate language records.
3. Add missing languages through the existing migration and seed conventions.
4. Allow users to select any supported language as their learning language.
5. Maintain the existing rule that the learning language cannot equal the user's interface/native language.
6. Ensure lessons, vocabulary, practice, revision, pronunciation and speaking activities use the selected learning language.
7. Update language-specific scripts, names, locale codes and text direction where necessary, especially for Urdu and Arabic.
8. Check Gemini/Gemini Live language support and pronunciation capabilities for every added language. Do not assume all languages are supported equally.
9. Do not display a language as fully supported if its actual learning content or speaking capability is missing. Use clear capability indicators where necessary.
10. Add appropriate beginner-level learning content and validation tests for each new language. Do not generate fake or duplicated translations.
11. Preserve existing users' progress, XP, vocabulary and completed lessons.
12. Update frontend language cards, search, filters and language selection.
13. Run relevant backend and frontend tests and report actual results.

Do not modify production Neon data, apply production migrations, or seed production without my explicit approval.

The objective is to make LingoTrack a multilingual learning platform where users can learn Indian regional languages as well as foreign languages.