LingoTrack — Publish Learning Content for All Supported Languages

Inspect the existing LingoTrack backend, database models, admin publishing workflow, seed data, and frontend language selection.

Current problem: German appears to be the only language with published learning content. I want learning content for every supported learning language, not just German.

Requirements

1. Audit every supported language
   
   - Identify all supported learning languages and their courses, units, questions, vocabulary, translations, and publication statuses.
   - Determine why content is missing, unpublished, or unavailable for each language.
   - Distinguish interface-only languages from languages that are actually supported as learning languages.

2. Complete content for every learning language
   
   - Ensure each supported learning language has a complete, coherent learning path with multiple units.
   - Include vocabulary, translations, grammar, sentence construction, practical conversations, and appropriate practice questions.
   - Provide accurate, natural content appropriate to each language and beginner level.
   - Ensure questions, answer options, correct answers, explanations, and vocabulary relationships are consistent.
   - Do not merely copy German sentences and replace individual words. Content must be linguistically appropriate for each language.

3. Publishing
   
   - Identify all valid draft or unpublished content for supported learning languages.
   - Validate the content before publishing it.
   - Ensure every supported learning language has its intended complete content published and accessible through the existing APIs and frontend.
   - Do not publish incomplete, invalid, duplicate, or unverified content just to increase published counts.
   - Update the admin interface only if necessary to make language-specific publishing status clear.

4. Preserve existing functionality
   
   - Keep Google authentication, onboarding, learning, progress, scoring, revision, vocabulary, practice, speaking, and admin features working.
   - Preserve existing API contracts and business logic unless a change is genuinely required and explained.
   - Ensure users can select a supported learning language and access its own published course content.

5. Safety and database constraints
   
   - Inspect the current implementation before making changes.
   - Do not delete existing users, progress, vocabulary records, or other learner data.
   - Do not modify Neon data, apply migrations, or run modified seed scripts against Neon without my explicit approval.
   - Prepare any required database changes and content-generation scripts safely, with validation and duplicate protection.

6. Testing and final report
   
   - Test content availability for every supported learning language.
   - Verify that each language's units, questions, vocabulary, and practice content are accessible.
   - Report which languages were audited, which already had complete content, which needed work, and which remain incomplete.
   - Clearly distinguish locally tested changes from changes actually applied to Neon.

Start with the audit and then implement the required fixes. Do not assume that publishing German content means all languages are complete.