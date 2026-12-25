import { Link } from 'react-router-dom'
import { LegalLayout, type LegalSectionLink } from './LegalLayout'

const SECTIONS: LegalSectionLink[] = [
  { id: 'acceptance', label: '1. Acceptance of Terms' },
  { id: 'eligibility', label: '2. Eligibility & Accounts' },
  { id: 'usage', label: '3. Permitted & Prohibited Use' },
  { id: 'ai-content', label: '4. AI Content Limitations' },
  { id: 'accuracy', label: '5. Learning & Translation Disclaimers' },
  { id: 'ip', label: '6. Intellectual Property' },
  { id: 'third-party', label: '7. Third-Party Services' },
  { id: 'termination', label: '8. Account Suspension & Termination' },
  { id: 'availability', label: '9. Availability & Liability' },
  { id: 'governing-law', label: '10. Governing Law' },
  { id: 'changes-contact', label: '11. Changes & Contact' },
]

export default function TermsOfServicePage() {
  return (
    <LegalLayout
      pageTitle="Terms of Service"
      badge="Terms of Service"
      headline="Terms for using LingoTrack"
      lead="Clear, fair terms covering account use, AI-assisted language tools, disclaimers, and service responsibilities."
      effectiveDate="December 20, 2026"
      canonicalUrl="https://lingo-track-lake.vercel.app/terms-of-service"
      currentPath="/terms-of-service"
      sections={SECTIONS}
    >
      <section id="acceptance">
        <h2>1. Acceptance of Terms</h2>
        <p>
          By accessing or using LingoTrack at{' '}
          <a href="https://lingo-track-lake.vercel.app" target="_blank" rel="noopener noreferrer">https://lingo-track-lake.vercel.app</a>, you agree to be bound by these
          Terms of Service and our <Link to="/privacy-policy">Privacy Policy</Link>. LingoTrack is operated as an independent
          project in India. If you do not agree to these terms, please do not use the service.
        </p>
      </section>

      <section id="eligibility">
        <h2>2. Eligibility &amp; Account Responsibilities</h2>
        <ul>
          <li>
            <strong>Guest &amp; Registered Access:</strong> Visitors may try the landing-page sample lesson without an account.
            Saving progress, tracking streaks, earning achievements, and using speaking or Lumo AI features require signing in
            with a valid Google account.
          </li>
          <li>
            <strong>Age Requirements:</strong> You must meet the minimum age required to hold a Google account and use online
            educational services in your jurisdiction, or use the service under parent or legal guardian supervision where
            required.
          </li>
          <li>
            <strong>Account Security:</strong> You are responsible for safeguarding the devices and Google account you use to
            sign in, and for activity occurring under your active session. Notify us promptly if you suspect unauthorized access.
          </li>
        </ul>
      </section>

      <section id="usage">
        <h2>3. Permitted &amp; Prohibited Usage</h2>
        <p>You may use LingoTrack strictly for personal, non-commercial language learning. You agree not to:</p>
        <ul>
          <li>Scrape, crawl, harvest, or bulk-extract course content, vocabulary, or user data automatically.</li>
          <li>
            Bypass or probe authentication controls, per-user AI rate limits, speaking session limits, or email unsubscribe
            protections.
          </li>
          <li>
            Attempt prompt injection, automated abuse, or generation of harmful, unlawful, harassing, or abusive content via
            Lumo AI or speaking practice.
          </li>
          <li>Reverse-engineer, disrupt, overload, or interfere with backend APIs or third-party service integrations.</li>
        </ul>
      </section>

      <section id="ai-content">
        <h2>4. AI-Generated Content Limitations</h2>
        <p>
          Features such as Lumo AI explanations, live AI tutor speaking practice, and session feedback reviews are powered by
          generative AI models (Google Gemini). Because generative models are probabilistic:
        </p>
        <ul>
          <li>AI responses may occasionally contain inaccuracies, incomplete grammar notes, or unnatural phrasing.</li>
          <li>
            Lumo AI and speaking feedback are educational aids only and cannot guarantee fluency, exam scores, or professional
            certification outcomes, nor can Lumo AI modify your XP, streak, or lesson completion records.
          </li>
        </ul>
      </section>

      <section id="accuracy">
        <h2>5. Language Learning &amp; Translation Accuracy Disclaimers</h2>
        <p>
          Translations, pronunciation guides, regional script transcriptions, and course examples are provided for general study
          purposes. Automated interface translations (via Google Cloud Translation) and Gemini Live voice recognition or
          spoken output can vary depending on dialect, accent, microphone audio quality, background noise, and context. LingoTrack
          does not independently certify or guarantee speech-recognition or translation accuracy across every language.
        </p>
      </section>

      <section id="ip">
        <h2>6. Intellectual Property Rights</h2>
        <ul>
          <li>
            <strong>LingoTrack Materials:</strong> The LingoTrack brand, Lumo mascot artwork, interface design, source code, and
            curated course lessons belong to LingoTrack and its contributors/licensors. You may not copy, resell, or redistribute
            them commercially without permission.
          </li>
          <li>
            <strong>Your Inputs:</strong> You retain any rights you hold in the questions and speech you input while using
            LingoTrack, subject to processing needed to deliver AI responses and feedback.
          </li>
          <li>
            <strong>Third-Party Marks:</strong> Google, Gemini, Neon, Vercel, and Render are trademarks of their respective
            owners.
          </li>
        </ul>
      </section>

      <section id="third-party">
        <h2>7. Third-Party Services</h2>
        <p>
          LingoTrack integrates third-party services including Google Sign-In, Google Gemini &amp; Translation APIs, Gmail API,
          Vercel, Render, Neon PostgreSQL, and (where enabled) Resend. Your access to features backed by these services depends
          on their continued availability and compliance with their applicable terms. Optional AI features may be temporarily
          rate-limited or unavailable if third-party quotas or service keys are unavailable.
        </p>
      </section>

      <section id="termination">
        <h2>8. Account Suspension &amp; Termination</h2>
        <ul>
          <li>
            We reserve the right to disable or suspend accounts that violate these Terms, abuse AI or email quotas, or attempt
            unauthorized access.
          </li>
          <li>
            You may stop using LingoTrack and sign out at any time, opt out of learning emails via Settings or{' '}
            <code>/unsubscribe</code>, or request manual account deletion by emailing{' '}
            <a href="mailto:rathikpoojary948@gmail.com">rathikpoojary948@gmail.com</a>.
          </li>
        </ul>
      </section>

      <section id="availability">
        <h2>9. Service Availability &amp; Limitations of Liability</h2>
        <p>
          LingoTrack is provided on an <strong>&ldquo;as is&rdquo;</strong> and <strong>&ldquo;as available&rdquo;</strong> basis
          without warranties of uninterrupted availability, error-free operation, or fitness for a particular purpose. To the
          maximum extent permitted by applicable law, LingoTrack and its operator will not be liable for any indirect, incidental,
          special, consequential, or loss-of-data damages arising out of your use of, or inability to use, the service or any
          AI-generated or translated content.
        </p>
      </section>

      <section id="governing-law">
        <h2>10. Governing Law</h2>
        <p>
          These Terms of Service are governed by and construed in accordance with the laws of <strong>India</strong>, without
          limiting any mandatory consumer protection rights that apply under the laws of your place of residence.
        </p>
      </section>

      <section id="changes-contact">
        <h2>11. Changes to Terms &amp; Contact Information</h2>
        <p>
          We may update these Terms of Service from time to time as LingoTrack evolves. Continued use of the application after an
          update is posted on this page constitutes acceptance of the revised Terms. Questions or notices may be sent to{' '}
          <a href="mailto:rathikpoojary948@gmail.com">rathikpoojary948@gmail.com</a>.
        </p>
      </section>
    </LegalLayout>
  )
}
