import { LegalLayout, type LegalSectionLink } from './LegalLayout'

const SECTIONS: LegalSectionLink[] = [
  { id: 'overview', label: '1. Overview & Operator' },
  { id: 'google-signin', label: '2. Google Sign-In Information' },
  { id: 'guest-users', label: '3. Guest & Visitor Data' },
  { id: 'learning-data', label: '4. Preferences & Learning Progress' },
  { id: 'speaking-audio', label: '5. Speaking Practice, Audio & Transcripts' },
  { id: 'ai-translation', label: '6. AI Learning (Lumo) & Translations' },
  { id: 'gmail-emails', label: '7. Email Delivery & Gmail API Usage' },
  { id: 'google-limited-use', label: '8. Google API User Data Policy & Limited Use' },
  { id: 'cookies-storage', label: '9. Cookies & Local Storage' },
  { id: 'providers', label: '10. Infrastructure & Third-Party Providers' },
  { id: 'retention-deletion', label: '11. Data Retention & Account Deletion' },
  { id: 'email-prefs', label: '12. Email Preferences & Privacy Rights' },
  { id: 'contact', label: '13. Contact Information' },
]

export default function PrivacyPolicyPage() {
  return (
    <LegalLayout
      pageTitle="Privacy Policy"
      badge="Privacy Policy"
      headline="How LingoTrack handles your data"
      lead="An honest, plain-language explanation of what information LingoTrack collects, how AI and Google services are used, and how you control your data."
      effectiveDate="December 20, 2026"
      canonicalUrl="https://lingo-track-lake.vercel.app/privacy-policy"
      currentPath="/privacy-policy"
      sections={SECTIONS}
    >
      <section id="overview">
        <h2>1. Overview &amp; Operator</h2>
        <p>
          LingoTrack is operated as an independent language-learning web application in India and hosted at{' '}
          <a href="https://lingo-track-lake.vercel.app" target="_blank" rel="noopener noreferrer">https://lingo-track-lake.vercel.app</a>. This Privacy Policy describes
          only the data practices actually implemented in LingoTrack across our React frontend, FastAPI backend, Neon PostgreSQL
          database, and connected third-party services.
        </p>
      </section>

      <section id="google-signin">
        <h2>2. Personal Information Collected Through Google Sign-In</h2>
        <p>
          LingoTrack uses Google Identity Services (Google Sign-In) for account creation and authentication. When you sign in
          with Google, Google sends a signed ID token to our backend, which verifies it server-side and stores the following
          account attributes:
        </p>
        <ul>
          <li>
            <strong>Google Subject Identifier (<code>google_sub</code>):</strong> A stable unique identifier from Google used as
            your account key.
          </li>
          <li>
            <strong>Name &amp; Email Address:</strong> Your display name and Google-verified email address.
          </li>
          <li>
            <strong>Profile Picture URL:</strong> Optional avatar URL returned by Google, displayed in Settings and your profile.
          </li>
          <li>
            <strong>Account Metadata:</strong> Your LingoTrack role (<code>learner</code> or <code>admin</code>), account status
            (<code>active</code> or <code>disabled</code>), creation timestamp, and last active timestamp.
          </li>
        </ul>
        <p>
          LingoTrack never sees, collects, or stores your Google password. Signing in with Google does <strong>not</strong> grant
          LingoTrack permission to read or manage your Gmail mailbox, Drive, Contacts, or Calendar.
        </p>
      </section>

      <section id="guest-users">
        <h2>3. Guest &amp; Unauthenticated Visitors</h2>
        <p>
          Visitors can browse the LingoTrack landing page, view supported languages, and try the interactive German sample
          lesson without signing in.
        </p>
        <ul>
          <li>Sample lesson exercises run entirely in your browser memory; sample XP and answers are not sent to or saved on our servers.</li>
          <li>
            If you switch the landing-page interface language or toggle sound effects as a visitor, your choice is stored only
            in your browser&apos;s <code>localStorage</code>.
          </li>
        </ul>
      </section>

      <section id="learning-data">
        <h2>4. Language Preferences &amp; Learning Progress</h2>
        <p>When you complete onboarding and study as a signed-in learner, LingoTrack stores:</p>
        <ul>
          <li>
            <strong>Learning Settings:</strong> Chosen interface language, target learning language, proficiency level (CEFR),
            daily XP goal, and global notification toggle.
          </li>
          <li>
            <strong>Course &amp; Study Progress:</strong> Completed lessons and units, XP totals, daily study streaks, question
            submission scores, vocabulary mastery states, revision schedules, and unlocked achievements.
          </li>
        </ul>
      </section>

      <section id="speaking-audio">
        <h2>5. Speaking Practice, Audio &amp; Conversation Transcripts</h2>
        <p>
          LingoTrack offers optional real-time speaking practice powered by the Google Gemini Live API when configured by the
          operator:
        </p>
        <ul>
          <li>
            <strong>Ephemeral Live Sessions:</strong> Your browser requests a short-lived, single-use session token from our
            backend (while our permanent API key remains strictly server-side) and streams audio directly to Google&apos;s Gemini
            Live WebSocket API for that scenario.
          </li>
          <li>
            <strong>No Server Audio Storage:</strong> LingoTrack does not record, store, or archive your microphone audio files on
            our backend servers.
          </li>
          <li>
            <strong>Feedback &amp; Quest Assessment Transcripts:</strong> After a speaking session finishes, if you trigger
            feedback or quest review, the text transcript generated in your browser for that session is sent to our backend and
            forwarded to the Gemini model solely to compute feedback, vocabulary suggestions, and objective completion.
            LingoTrack does not persistently store or log raw speaking transcripts on its backend servers.
          </li>
        </ul>
      </section>

      <section id="ai-translation">
        <h2>6. AI-Powered Learning (Lumo AI) &amp; Translation Services</h2>
        <ul>
          <li>
            <strong>Lumo AI Assistant:</strong> When you select text on a course, dashboard, or practice screen and ask Lumo for
            help, our backend sends the selected text, your question or chat context, and your saved interface language, learning
            language, and level to Google&apos;s Gemini API to generate an educational explanation. Lumo AI cannot read or modify
            your grades, XP, or settings, and LingoTrack does not save Lumo chat histories or write learner prompts to server
            logs.
          </li>
          <li>
            <strong>Interface Translation Service:</strong> When translating LingoTrack interface strings into additional
            languages, our backend calls Google Cloud Translation API using static catalog keys (never personal learner notes)
            and caches the resulting UI translations in our database and browser <code>localStorage</code>.
          </li>
        </ul>
      </section>

      <section id="gmail-emails">
        <h2>7. Gmail API &amp; Email Automation</h2>
        <p>
          When outbound email delivery is enabled by the operator, LingoTrack uses its own server-side Gmail API service
          account (authenticated via OAuth 2.0 with the <code>https://www.googleapis.com/auth/gmail.send</code> scope—or, if
          configured alternatively, SMTP or Resend) strictly to send application emails to learners&apos; verified email addresses:
        </p>
        <ul>
          <li>
            <strong>Transactional Account Emails:</strong> A one-time welcome email upon first registration.
          </li>
          <li>
            <strong>Optional Learning Emails:</strong> Achievement milestone notifications, course completion summaries, streak
            milestones, and inactivity reminders (respecting per-user daily caps and consent settings).
          </li>
          <li>
            <strong>Email Metadata Stored:</strong> Outbox delivery records (recipient email, template name, status, timestamps,
            and provider message ID), email preference flags, and bounce/complaint suppression records to prevent duplicate or
            undeliverable sends. LingoTrack does not include tracking pixels in emails.
          </li>
        </ul>
      </section>

      <section id="google-limited-use">
        <h2>8. Google API Services User Data Policy &amp; Limited Use</h2>
        <p>
          LingoTrack&apos;s use and transfer of information received from Google APIs adhere to the{' '}
          <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer">
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements:
        </p>
        <ul>
          <li>
            Google user data (name, email, profile picture, and Google subject ID from Sign-In) is accessed and used strictly to
            create and authenticate your LingoTrack account, display your profile, and send LingoTrack emails you are eligible to
            receive.
          </li>
          <li>
            LingoTrack&apos;s Gmail API integration uses only the <code>gmail.send</code> scope on its own application sender
            account to transmit outgoing application messages—never to read, scan, or access users&apos; personal Gmail messages.
          </li>
          <li>
            We never sell Google user data, never share it with data brokers or advertisers, and never allow humans to read it
            except where necessary for security, legal compliance, or direct user support requested by you.
          </li>
        </ul>
      </section>

      <section id="cookies-storage">
        <h2>9. Cookies &amp; Browser Storage</h2>
        <ul>
          <li>
            <strong>Session Cookie (<code>lingotrack_session</code>):</strong> After you sign in with Google, the backend sets a
            first-party, <code>HttpOnly</code> JWT session cookie (<code>SameSite=lax</code>) to authenticate API requests. It is
            cleared when you click Logout.
          </li>
          <li>
            <strong>Browser <code>localStorage</code>:</strong> Used solely on your device for visitor interface language choice
            (<code>lingotrack.visitorLanguage</code>), cached interface translations (<code>lingotrack.i18n.*</code>), and sound
            effect preferences (<code>lingotrack.sound</code>). We do not use advertising or cross-site analytics cookies.
          </li>
        </ul>
      </section>

      <section id="providers">
        <h2>10. Database Storage &amp; Third-Party Service Providers</h2>
        <p>LingoTrack relies on the following third-party providers strictly to operate the service:</p>
        <ul>
          <li><strong>Vercel:</strong> Hosts and serves the frontend React web application.</li>
          <li><strong>Render:</strong> Hosts the Python FastAPI backend API.</li>
          <li><strong>Neon:</strong> Hosts the managed PostgreSQL database storing user accounts, progress, settings, and email logs.</li>
          <li>
            <strong>Google LLC:</strong> Provides Google Sign-In verification, Gemini Live / Gemini AI models (speaking, feedback,
            and Lumo AI), Cloud Translation API, and Gmail API (<code>gmail.send</code>) outbound mail transport.
          </li>
          <li><strong>Resend (if configured):</strong> Alternative transactional email delivery provider and webhook receiver.</li>
        </ul>
      </section>

      <section id="retention-deletion">
        <h2>11. Data Retention &amp; Deletion Procedures</h2>
        <p>
          Account records, learning progress, settings, and email delivery/preference logs are retained in our Neon PostgreSQL
          database for as long as your account remains active or until you request deletion.
        </p>
        <p>
          LingoTrack does <strong>not</strong> currently provide an automated self-service &ldquo;Delete Account&rdquo; button
          inside the application. To request manual account deactivation or deletion of your account and learning data, please
          email <a href="mailto:rathikpoojary948@gmail.com">rathikpoojary948@gmail.com</a> from your registered Google email
          address. Upon manual removal of a user record, linked learning settings, course progress, achievements, and email
          preferences are deleted, while unlinked email suppression entries or anonymized delivery logs (with user reference
          cleared) may remain only as needed to prevent unwanted emails to bounced/complained addresses.
        </p>
      </section>

      <section id="email-prefs">
        <h2>12. Email Preferences, Unsubscribe &amp; User Rights</h2>
        <ul>
          <li>
            <strong>Manage Email Updates:</strong> Signed-in learners can toggle achievements, reminders, or global notifications
            at any time in <strong>Settings</strong> (<code>/app/settings</code>).
          </li>
          <li>
            <strong>One-Click &amp; Link Unsubscribe:</strong> Every learning email includes a signed unsubscribe link opening{' '}
            <code>/unsubscribe</code> as well as RFC 8058 one-click unsubscribe headers. Unsubscribing stops all nonessential
            achievement, streak, and reminder emails immediately.
          </li>
          <li>
            <strong>Access, Correction &amp; Deletion Rights:</strong> Subject to applicable law, you may request access to,
            correction of, or deletion of your personal data by contacting{' '}
            <a href="mailto:rathikpoojary948@gmail.com">rathikpoojary948@gmail.com</a>.
          </li>
        </ul>
      </section>

      <section id="contact">
        <h2>13. Contact Information &amp; Policy Updates</h2>
        <p>
          If you have questions about this Privacy Policy, Google user data handling, or a deletion request, contact the
          LingoTrack operator at{' '}
          <a href="mailto:rathikpoojary948@gmail.com">rathikpoojary948@gmail.com</a>. Material updates will be posted on this
          page with an updated Effective Date.
        </p>
      </section>
    </LegalLayout>
  )
}
