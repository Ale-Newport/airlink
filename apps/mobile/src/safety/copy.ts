import type { ReportCategory, SafetyCategory } from '@airlink/core';
import { brand } from '@airlink/config';

/**
 * Words for everything safety-related, in one place.
 */
export const safetyCopy = {
  terms: {
    title: 'Before you connect',
    lead: 'AirLink puts you in touch with people near you. To keep it a place people are glad to be, everyone agrees to the same rules.',
    rules: [
      'No harassment, hate speech, threats or sexual content. There is zero tolerance.',
      'Abusive messages and names are filtered on your phone.',
      'You can report or block anyone, at any time. Blocking is instant.',
      'Reports are reviewed within 24 hours of reaching us. People who break the rules are removed.',
    ],
    readTerms: 'Terms of Use',
    readCommunity: 'Community Guidelines',
    readPrivacy: 'Privacy Policy',
    agree: 'I agree to the Terms of Use and Community Guidelines',
    agreeHint: 'Required to find people nearby, chat and play.',
    optionalTitle: 'Help improve AirLink (optional)',
    analytics: 'Share anonymous usage analytics',
    analyticsHint: 'Which features and games are used. Never names, messages or IDs.',
    diagnostics: 'Share crash reports',
    diagnosticsHint: 'Technical details when something breaks. Never content.',
    continue: 'Agree and Continue',
    mustAgree: 'Tick the box above to continue.',
    gateTitle: 'Updated Terms of Use',
    gateLead: 'Please read and accept the current terms to keep using AirLink with people nearby.',
  },
  filter: {
    sendTitle: 'Message not sent',
    sendBody: (category: SafetyCategory): string =>
      `It looks like it contains ${describe(category)}, which AirLink doesn't allow. Your draft is still there to edit.`,
    nameOffensive: 'That name isn’t allowed. Names are shown to everyone nearby.',
    hiddenMessage: 'Message hidden: it may contain abusive content.',
    hiddenBlocked: 'Message from a blocked person.',
    hiddenName: 'Hidden name',
    guessHidden: '•••',
  },
  report: {
    menuReport: (name: string): string => `Report ${name}…`,
    menuReportMessage: 'Report Message…',
    menuBlock: (name: string): string => `Block ${name}`,
    menuUnblock: (name: string): string => `Unblock ${name}`,
    menuLabel: (name: string): string => `Report or block ${name}`,
    reportOrBlock: 'Report or Block…',
    title: 'Report',
    whatHappened: 'What’s the problem?',
    detailsLabel: 'Anything else we should know? (optional)',
    detailsPlaceholder: 'What happened, and when',
    evidence: 'Included with your report',
    evidenceNone: 'No message is attached. We’ll receive the category, your note and who you’re reporting.',
    alsoBlock: (name: string): string => `Also block ${name}`,
    alsoBlockHint: 'They won’t be able to contact you, and their messages disappear from your screen.',
    submit: 'Send Report',
    offlineNote: 'No internet? Your report is saved on this phone and sent automatically when you’re back online.',
    notConfigured: 'Reports can’t be delivered from this build yet. Use “Email Report” on the next screen to reach us.',
    sentTitle: 'Report saved',
    sentBodyReceived: (ref: string): string => `We received your report ${ref}. We review every report within 24 hours.`,
    sentBodyPending: (ref: string): string =>
      `Your report ${ref} is saved on this phone and will be sent as soon as you have internet. You can check it in Settings → My Reports.`,
    emailReport: 'Email Report',
    emailSubject: (ref: string): string => `${brand.name} report ${ref}`,
    categories: {
      harassment: 'Harassment or bullying',
      hate: 'Hate speech',
      inappropriate: 'Inappropriate content',
      threat: 'Threats or violence',
      spam: 'Spam',
      other: 'Other',
    } satisfies Record<ReportCategory, string>,
    status: {
      pending: 'Waiting for internet',
      received: 'Received by AirLink',
      rejected: 'Could not be delivered',
    },
    blockNotice: 'Block notification',
  },
  block: {
    confirmTitle: (name: string): string => `Block ${name}?`,
    confirmBody:
      'They won’t be able to connect to you, message you or invite you to games, and their messages will be hidden. They won’t be told. You can unblock them in Settings → Blocked Users.',
    confirm: 'Block',
    doneTitle: (name: string): string => `${name} is blocked`,
    doneBody: 'Their messages are hidden and they can no longer reach you. AirLink has been notified.',
    unblockTitle: (name: string): string => `Unblock ${name}?`,
    unblockBody: 'They’ll be able to find you and connect to you again. Hidden messages from them will reappear.',
    unblock: 'Unblock',
    emptyTitle: 'No one is blocked',
    emptyBody: 'People you block appear here. Blocking is instant and lasts until you unblock them.',
    blockedOn: (when: string): string => `Blocked ${when}`,
  },
  myReports: {
    emptyTitle: 'No reports',
    emptyBody: 'Reports you send, and the people you block, appear here with their delivery status.',
    sendNow: 'Try Sending Now',
    pendingFooter: 'Reports waiting for internet are sent automatically the next time AirLink is open with a connection.',
  },
  suspended: {
    title: 'Your AirLink ID is suspended',
    body: 'This identity broke AirLink’s Terms of Use and can’t be used to connect with others.',
    appeal: 'If you think this is a mistake, email us with your AirLink ID and we’ll review it.',
    contact: 'Email Support',
  },
};

function describe(category: SafetyCategory): string {
  switch (category) {
    case 'hate':
      return 'hate speech';
    case 'sexual':
      return 'sexual content';
    case 'threat':
      return 'a threat';
    case 'harassment':
      return 'abusive language';
    case 'profanity':
      return 'offensive language';
  }
}
