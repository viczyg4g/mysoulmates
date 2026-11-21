/**
 * Structured legal content for MySoulmates Privacy Policy and Terms of Service.
 * Formatted in plain, warm, accessible English for Nigerian readers.
 */

import { SUPPORT_WHATSAPP, SUPPORT_EMAIL } from '../config';

export interface LegalSection {
  id: string;
  heading: string;
  paragraphs: string[];
  bulletPoints?: string[];
}

export interface LegalDocument {
  title: string;
  lastUpdated: string;
  summary: string;
  sections: LegalSection[];
}

export const PRIVACY_POLICY: LegalDocument = {
  title: 'Privacy Policy',
  lastUpdated: 'October 31, 2026',
  summary:
    'At MySoulmates, your privacy is our highest priority. We do not operate public catalogues, open directories, or searchable dating pools. This document explains how we collect, use, and protect your information under the Nigeria Data Protection Act 2023.',
  sections: [
    {
      id: 'who-we-are',
      heading: '1. Who We Are',
      paragraphs: [
        'MySoulmates is a private matrimonial matchmaking service operated by G4G Digital Hub, located in Abuja, Federal Capital Territory, Nigeria.',
        'We facilitate intentional introductions between marriage-minded adults. Unlike conventional dating apps, we do not expose your profile, photograph, or contact information to the public.',
      ],
    },
    {
      id: 'what-we-collect',
      heading: '2. What We Collect',
      paragraphs: [
        'To deliver personalized matchmaking introductions, we collect information you provide directly during the signup quiz and profile form, as well as necessary technical records:',
      ],
      bulletPoints: [
        'Readiness Quiz Responses: Your stated timeline, relationship history, age range, marital status, and partner priorities.',
        'Contact Information: Your full legal name, active WhatsApp phone number, and optional email address.',
        'Confidential Profile Details: State of origin, state and country of residence, genotype, religious beliefs, denomination, education level, occupation, personal biography, and age preferences.',
        'Photographs: Private portrait photographs uploaded by you to help our matchmaking desk verify authenticity and coordinate introductions.',
        'Payment & Transaction Records: Confirmation of payment status and plan selected. We do not collect or store debit or credit card numbers.',
        'Technical & Attribution Data: The advertising campaign or link you came from (such as UTM tags), which helps us understand which campaigns work.',
      ],
    },
    {
      id: 'why-we-use-it',
      heading: '3. Why We Use Your Information and Legal Basis',
      paragraphs: [
        'Under the Nigeria Data Protection Act 2023 (NDPA), we process your personal data under two clear legal bases: your explicit consent and the fulfillment of our contractual agreement to provide the paid matchmaking service.',
        'We use your data solely for the following purposes:',
      ],
      bulletPoints: [
        'Evaluating your preferences and assessing compatibility against potential candidates.',
        'Contacting you via WhatsApp or email regarding your membership, profile status, and potential introductions.',
        'Confirming your one-time membership payment and activating your profile access.',
        'Maintaining the security and integrity of our membership community.',
      ],
    },
    {
      id: 'who-sees-it',
      heading: '4. Who Sees Your Information',
      paragraphs: [
        'Your personal information is kept strictly confidential. It is seen only by:',
        "Optional community group: Joining our Telegram community group is optional. What you post there can be seen by other group members and is also governed by Telegram's own privacy rules. Please do not post personal details, photos or phone numbers in the group.",
      ],
      bulletPoints: [
        'Our Matchmaking Desk: Authorized internal team members who evaluate submissions and arrange introductions.',
        'Potential Matches (With Your Explicit Consent): When the matchmaking desk introduces a candidate to you (and you to them), the introduced member sees your name, age, state and country of residence, religion and denomination, education, occupation, genotype, short bio and up to three watermarked photographs. Phone numbers and contact details are never displayed on the page. They are shared only when both members express interest and the matchmaking desk coordinates the introduction.',
        'Trusted Infrastructure Service Providers: Supabase (encrypted database and private file storage), Bachs (secure payment processing), WhatsApp / Meta (private messaging communication), and our secure web hosting provider.',
      ],
    },
    {
      id: 'international-processing',
      heading: '5. International Data Processing',
      paragraphs: [
        'Some of our service providers (such as database, file storage, messaging and payment providers) may process data on servers outside Nigeria.',
        'We choose established providers and rely on their security and data-protection commitments. Where the law requires it, we take steps to make sure your data is appropriately protected when it is processed outside Nigeria.',
      ],
    },
    {
      id: 'data-retention',
      heading: '6. How Long We Keep Your Data',
      paragraphs: [
        'We retain your profile data, photographs, and contact records for the duration of your active membership plus 12 months. After this 12-month period, your records are either securely deleted from our databases or permanently anonymized for historical statistics.',
        'You may also request earlier deletion of your records at any time by contacting our support team.',
      ],
    },
    {
      id: 'your-rights',
      heading: '7. Your Rights Under the Nigeria Data Protection Act 2023',
      paragraphs: [
        'As a data subject in Nigeria, you enjoy full statutory rights under the NDPA 2023, including:',
      ],
      bulletPoints: [
        'Right to Access: You may request confirmation of the personal records we hold about you.',
        'Right to Rectification: You may correct or update inaccurate or incomplete information in your profile.',
        'Right to Erasure: You may request the deletion of your personal data when it is no longer required for the service.',
        'Right to Withdraw Consent: You may withdraw your consent for prospective match sharing at any time.',
        'Right to Object: You may object to any processing not strictly required for delivering your membership.',
        'Right to Data Portability: You may request a structured copy of the personal information you provided to us.',
        'Right to Lodge a Complaint: You have the right to lodge a formal complaint with the Nigeria Data Protection Commission (NDPC) if you believe your privacy rights have been breached.',
      ],
    },
    {
      id: 'security',
      heading: '8. Security Measures',
      paragraphs: [
        'We take reasonable technical and organizational steps to protect your information. Photos are kept in private storage and are only opened by the matchmaking desk through links that expire after a short time. Access to the administration area is limited to authorized staff who sign in with a personal account.',
        'Payments are processed by our payment provider, Bachs. MySoulmates does not see or store your card details. No online service can promise perfect security, so please also protect your own phone and WhatsApp account.',
      ],
    },
    {
      id: 'age-requirement',
      heading: '9. Age Requirement (21 and Above Only)',
      paragraphs: [
        'MySoulmates is designed exclusively for adults aged 21 and above who are genuinely prepared for matrimony. We do not knowingly collect or solicit data from anyone under the age of 21.',
        'If we discover that a profile belongs to an individual under 21 years of age, we will immediately terminate the account and permanently delete all associated personal records.',
      ],
    },
    {
      id: 'cookies-and-storage',
      heading: '10. Cookies and Browser Storage',
      paragraphs: [
        "Our website does not use tracking cookies for third-party advertising. We use your browser's temporary storage only to remember your progress, your selected plan and your secure access link during your visit.",
        'If advertising measurement pixels are introduced in the future to track campaign performance, this section will be updated with explicit notice.',
      ],
    },
    {
      id: 'changes-to-policy',
      heading: '11. Changes to This Policy',
      paragraphs: [
        'We may update this Privacy Policy from time to time to reflect operational, legal, or regulatory adjustments. Any revisions will be published on this page with an updated "Last Updated" date.',
        'We encourage you to review this page periodically to remain informed about our privacy practices.',
      ],
    },
    {
      id: 'contact',
      heading: '12. Contact Information',
      paragraphs: [
        'If you have questions about this Privacy Policy or wish to exercise any of your data protection rights, please reach out to our data privacy team:',
      ],
      bulletPoints: [
        `Operator: MySoulmates, operated by G4G Digital Hub`,
        `Location: Abuja, Federal Capital Territory, Nigeria`,
        `Email: ${SUPPORT_EMAIL}`,
        `WhatsApp Support: +${SUPPORT_WHATSAPP}`,
      ],
    },
  ],
};

export const TERMS_OF_SERVICE: LegalDocument = {
  title: 'Terms of Service',
  lastUpdated: 'October 31, 2026',
  summary:
    'Please read these Terms of Service carefully before joining MySoulmates. By accessing our website, completing the signup quiz, paying for a membership plan, or submitting your profile, you agree to be bound by these Terms.',
  sections: [
    {
      id: 'about-the-service',
      heading: '1. About the Service',
      paragraphs: [
        'MySoulmates is an intentional matchmaking service operated by G4G Digital Hub in Abuja, Nigeria. Our service provides facilitated, one-on-one introductions for adults seeking a lifelong marriage partner.',
        'Important Notice on Guarantees: Our matchmaking desk reviews member preferences and introduces compatible candidates in good faith. However, human relationships depend on personal chemistry, mutual attraction, and individual decisions. We do not and cannot guarantee that any match will be made, that an introduction will lead to marriage, or that any specific outcome will occur.',
      ],
    },
    {
      id: 'who-can-join',
      heading: '2. Eligibility (Who Can Join)',
      paragraphs: [
        'To register and maintain a membership with MySoulmates, you must meet all of the following criteria:',
      ],
      bulletPoints: [
        'You must be at least 21 years of age.',
        'You must be unmarried (single, legally divorced, or widowed). Married individuals are strictly prohibited from joining.',
        'You must provide truthful, accurate, and authentic personal details and photographs.',
        'You may only register and maintain one individual profile. Proxy accounts or submitting details on behalf of another person without authorization is forbidden.',
      ],
    },
    {
      id: 'account-and-profile',
      heading: '3. Your Account and Profile',
      paragraphs: [
        'You are responsible for ensuring that all information you submit—including your age, marital history, genotype, faith, education, and occupation—is truthful and up to date.',
        'Our matchmaking desk reserves the right to review every profile submission, request clarifying documentation or updated photographs, approve profiles that meet our standards, or reject any submission that contains misleading or inappropriate material.',
      ],
    },
    {
      id: 'plans-and-payment',
      heading: '4. Plans and Payment',
      paragraphs: [
        'Source of Truth for Prices: The official membership plans, current prices in Nigerian Naira (₦), and specific inclusions are displayed directly on our plans page (/payment). The plans page is the definitive source of truth regarding pricing and duration.',
        'Payment Processing: All payments are one-time fees processed securely in Naira by our authorized third-party payment partner, Bachs. MySoulmates does not store card numbers. Your private profile access link is generated and unlocked only after payment is confirmed.',
      ],
    },
    {
      id: 'refund-policy',
      heading: '5. Refund Policy',
      paragraphs: [
        'We maintain a clear, fair, and transparent refund rule:',
      ],
      bulletPoints: [
        'Within 48 Hours Before Profile Submission: You are eligible for a full refund upon request within 48 hours of payment, provided you have NOT yet submitted your confidential profile form.',
        'After Profile Submission: Once your profile form has been submitted, payments are not refundable, because our matchmaking desk has started work on your profile. The only exceptions are duplicate or mistaken charges and a failure by MySoulmates to provide the service, which we will refund.',
        'Payment of Refunds: Approved refunds will be returned strictly to the original payment method used during checkout.',
        'Requesting a Refund: All refund requests must be submitted in writing via email to support@mysoulmates.com.ng or through our official WhatsApp desk.',
      ],
    },
    {
      id: 'definitions-match-lifetime',
      heading: '6. Key Definitions: What "Match" and "Lifetime" Mean',
      paragraphs: [
        'To prevent ambiguity, the following terms have specific meanings under this agreement:',
      ],
      bulletPoints: [
        'A "Match" means a candidate profile that our matchmaking desk introduces to you which fits your stated preferences regarding values, age range, faith, or genotype.',
        '"Lifetime" (as used in the Eternal Bond plan) means for as long as MySoulmates continues to operate its matchmaking service. It does not imply the natural lifespan of any human being or an indefinite corporate existence.',
      ],
    },
    {
      id: 'member-conduct',
      heading: '7. Member Conduct and Prohibited Activities',
      paragraphs: [
        'Our community is founded upon integrity, mutual respect, and marriage-minded seriousness. You strictly agree not to:',
      ],
      bulletPoints: [
        'Falsify your identity, age, marital status, health genotype, or background.',
        'Join or use the service if you are currently married under civil, traditional, or religious law.',
        'Harass, abuse, demean, or stalk any member or matchmaking desk staff member.',
        'Solicit money, loans, gifts, airtime, investments, or commercial opportunities from anyone introduced through the service.',
        'Screenshot, reproduce, publish, or distribute the personal details, photographs, or phone numbers of any member introduced to you.',
      ],
    },
    {
      id: 'safety-guidelines',
      heading: '8. Safety Guidelines for Personal Meetings',
      paragraphs: [
        'While our desk takes deliberate care in reviewing applications, you are solely responsible for exercising wise judgment in your personal interactions with introduced candidates:',
      ],
      bulletPoints: [
        'Meet in Public Places: Always arrange initial in-person meetings in well-lit, public locations (such as reputable restaurants or cafes). Inform a trusted family member or friend about your whereabouts.',
        'Never Send Money: Under no circumstances should you ever send money, transfer funds, or offer financial assistance to someone you met through MySoulmates. If anyone asks you for money, terminate contact immediately and report them to us.',
        'Independent Verification: Take your time to verify a candidate’s background, values, and family compatibility before committing to an emotional or marital relationship.',
        'Report Concerns: If a candidate behaves suspiciously, displays dishonesty, or violates these Terms, report them immediately to our desk via WhatsApp or email.',
      ],
    },
    {
      id: 'removal-of-members',
      heading: '9. Removal of Members and Account Termination',
      paragraphs: [
        'We reserve the right to immediately suspend or permanently terminate the account and membership of any individual who violates these Terms, engages in fraudulent behavior, mistreats other members, or does not pass our profile review.',
        'Termination resulting from a breach of these Terms is non-refundable.',
      ],
    },
    {
      id: 'privacy-reference',
      heading: '10. Privacy and Confidentiality',
      paragraphs: [
        'Your privacy is governed by our Privacy Policy, accessible at /privacy. When our matchmaking desk introduces a candidate to you, they see your name, age, state and country of residence, religion and denomination, education, occupation, genotype, short bio and up to three watermarked photographs.',
        'Direct phone numbers and contact details are never shown on your private matches page. Contact details are shared only when both members confirm mutual interest and the matchmaking desk coordinates your introduction.',
      ],
    },
    {
      id: 'limits-of-responsibility',
      heading: '11. Limits of Responsibility and Liability',
      paragraphs: [
        'To the maximum extent permitted by applicable laws of the Federal Republic of Nigeria, MySoulmates, G4G Digital Hub, and its directors, agents, and staff shall not be liable for any indirect, incidental, special, or consequential damages arising from your use of the service or your interactions with other members.',
        'We do not control and are not responsible for the independent actions, conduct, communications, or character of individuals introduced through the platform. Nothing in these Terms shall limit or exclude any statutory rights that cannot be limited under Nigerian law.',
      ],
    },
    {
      id: 'changes-to-terms',
      heading: '12. Changes to These Terms',
      paragraphs: [
        'We may update or revise these Terms from time to time. The latest version will always be posted on this page with the effective "Last Updated" date.',
        'Your continued use of MySoulmates following any updates indicates your full acceptance of the revised Terms.',
      ],
    },
    {
      id: 'governing-law',
      heading: '13. Governing Law and Jurisdiction',
      paragraphs: [
        'These Terms of Service and any dispute or claim arising out of or in connection with them shall be governed by and construed in accordance with the laws of the Federal Republic of Nigeria.',
        'Any unresolved dispute arising under these Terms shall be subject to the exclusive jurisdiction of the competent courts of Nigeria.',
      ],
    },
    {
      id: 'contact',
      heading: '14. Contact Information',
      paragraphs: [
        'For inquiries regarding these Terms of Service, membership support, or formal notices, please contact us:',
      ],
      bulletPoints: [
        `Operator: MySoulmates, operated by G4G Digital Hub`,
        `Location: Abuja, Federal Capital Territory, Nigeria`,
        `Email: ${SUPPORT_EMAIL}`,
        `WhatsApp Desk: +${SUPPORT_WHATSAPP}`,
      ],
    },
  ],
};
