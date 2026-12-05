// Containment playbooks for the incidents callers most often report in India.
// `say` is what the agent reads out (short, phone-friendly). `detail` goes into
// the SMS summary and the responder dashboard.

export const OFFICIAL = {
  helpline: '1930',
  portal: 'cybercrime.gov.in',
  emergency: '112',
  sancharSaathi: 'sancharsaathi.gov.in',
};

export const PLAYBOOKS = {
  upi_bank_fraud: {
    title: 'Money lost through UPI, card or net banking',
    timeCritical: true,
    steps: [
      { say: 'Call your bank\'s fraud line, using the number on the back of your card or inside the official app, and ask them to block UPI, cards and net banking.', detail: 'Block UPI/cards/net banking via the bank\'s official fraud line (number on card or official app, never from a web search).' },
      { say: 'Call one nine three zero, the National Cyber Crime Helpline. The sooner you call, the better the chance the money can be frozen.', detail: 'Call 1930 (National Cyber Crime Helpline) immediately so the funds can be put on hold.' },
      { say: 'Keep the transaction ID, the amount, the time and the receiver\'s UPI ID or account number ready. Take screenshots.', detail: 'Save transaction ID / UTR, amount, time, receiver UPI ID or account, and screenshots of chats.' },
      { say: 'File a complaint on cybercrime dot gov dot in and save the acknowledgement number.', detail: 'File the complaint on cybercrime.gov.in and keep the acknowledgement number.' },
      { say: 'Ignore anyone who calls offering to recover the money for a fee. That is a second scam.', detail: 'Do not engage with "recovery agents" who ask for fees.' },
    ],
  },
  otp_or_pin_shared: {
    title: 'OTP, PIN or password shared with someone',
    timeCritical: true,
    steps: [
      { say: 'Call your bank\'s official fraud line now and ask them to block the account or card the code was for.', detail: 'Block the affected card/account through the bank\'s official fraud line.' },
      { say: 'Change your UPI PIN and net banking password from your own phone.', detail: 'Reset UPI PIN and banking passwords from a trusted device.' },
      { say: 'Open your banking and email apps and log out every device you don\'t recognise.', detail: 'Sign out unknown devices and sessions; remove unknown payees/beneficiaries.' },
      { say: 'If any money has already gone, call one nine three zero straight away.', detail: 'If money moved, call 1930 and file on cybercrime.gov.in.' },
    ],
  },
  digital_arrest: {
    title: 'Fake police, CBI, customs or courier ("digital arrest") call',
    timeCritical: false,
    steps: [
      { say: 'First, you are not under arrest. Real police, CBI or customs never arrest anyone on a video call and never ask for money to clear your name.', detail: 'No Indian agency performs "digital arrest" or asks for payment over a call.' },
      { say: 'Hang up and don\'t answer that number again. Don\'t join any video call they send.', detail: 'Disconnect, block the number, do not join video calls.' },
      { say: 'Do not transfer any money, even to a so-called safe account or RBI account.', detail: 'Never transfer to "safe", "verification" or "RBI" accounts.' },
      { say: 'Report the number on the Chakshu section of sanchar saathi dot gov dot in, and tell a family member what happened.', detail: 'Report the caller on Sanchar Saathi (Chakshu) and tell someone you trust.' },
      { say: 'If you have already paid, call one nine three zero now.', detail: 'If any money was paid, call 1930 immediately and file on cybercrime.gov.in.' },
    ],
  },
  remote_access_app: {
    title: 'Installed a screen-sharing app (AnyDesk, TeamViewer, QuickSupport) on a caller\'s request',
    timeCritical: true,
    steps: [
      { say: 'Turn off mobile data and Wi-Fi on that phone right now.', detail: 'Disconnect the device from the internet.' },
      { say: 'Uninstall the screen-sharing app, and any app the caller asked you to install.', detail: 'Uninstall AnyDesk/TeamViewer/QuickSupport and any other app they suggested.' },
      { say: 'From a different phone, call your bank\'s fraud line and block your accounts and cards.', detail: 'Use another device to block bank accounts, cards and UPI.' },
      { say: 'Change your banking and email passwords from a different device.', detail: 'Change passwords from a clean device; enable two-factor authentication.' },
      { say: 'If money moved, call one nine three zero.', detail: 'If funds moved, call 1930 and file on cybercrime.gov.in.' },
    ],
  },
  phishing_click: {
    title: 'Clicked a suspicious link or entered details on a fake site',
    timeCritical: false,
    steps: [
      { say: 'Close that page and don\'t enter anything more.', detail: 'Close the page; do not submit more information.' },
      { say: 'Change the password you typed there, and anywhere else you use the same password.', detail: 'Change the exposed password everywhere it was reused.' },
      { say: 'Turn on two-step verification for that account.', detail: 'Enable two-factor authentication.' },
      { say: 'If you entered card or bank details, call your bank\'s fraud line to block the card.', detail: 'If card/bank details were entered, block them via the bank.' },
      { say: 'If a file downloaded, delete it and run your phone or computer\'s security scan.', detail: 'Delete downloaded files/APKs and run a malware scan.' },
    ],
  },
  account_takeover: {
    title: 'Social media or email account hacked',
    timeCritical: false,
    steps: [
      { say: 'Use the app\'s official "forgot password" or "hacked account" page to get back in.', detail: 'Recover via the platform\'s official recovery flow.' },
      { say: 'Once you\'re in, change the password and log out of all other sessions.', detail: 'Change password; revoke all other sessions and unknown linked apps.' },
      { say: 'Turn on two-step verification.', detail: 'Enable two-factor authentication.' },
      { say: 'Warn your contacts not to send money to anyone using your account.', detail: 'Warn contacts about impersonation / money requests.' },
      { say: 'Report the hack to the platform, and on cybercrime dot gov dot in if someone is impersonating you.', detail: 'Report to the platform and on cybercrime.gov.in if impersonation continues.' },
    ],
  },
  sextortion: {
    title: 'Threatened with intimate photos or videos',
    timeCritical: false,
    steps: [
      { say: 'This is not your fault, and you are not alone. Please don\'t pay. Paying almost always leads to more demands.', detail: 'Do not pay; payment leads to repeat demands.' },
      { say: 'Stop replying, but don\'t delete the chat yet. Take screenshots of the profile and messages.', detail: 'Stop engaging; preserve evidence (screenshots, profile links).' },
      { say: 'Block and report the account on that platform.', detail: 'Block and report the account on the platform.' },
      { say: 'Report it on cybercrime dot gov dot in. If intimate images are involved, the website stop N C I I dot org can help stop them being shared.', detail: 'Report on cybercrime.gov.in; use StopNCII.org to hash intimate images.' },
      { say: 'Talk to someone you trust today. If you feel unsafe, call one one two.', detail: 'Reach out to someone you trust; call 112 if in danger.' },
    ],
  },
  lost_phone_sim: {
    title: 'Phone lost or stolen, or SIM suddenly stopped working',
    timeCritical: true,
    steps: [
      { say: 'Call your mobile operator from another phone and block the SIM.', detail: 'Block the SIM through the operator.' },
      { say: 'Call your bank and block UPI and mobile banking on that number.', detail: 'Block UPI/mobile banking linked to the number.' },
      { say: 'Block the phone itself using the CEIR service on sanchar saathi dot gov dot in, after filing a police report.', detail: 'File a police report, then block the IMEI on Sanchar Saathi (CEIR).' },
      { say: 'Change your email and social media passwords.', detail: 'Change passwords for accounts logged in on the device.' },
    ],
  },
  job_or_investment_scam: {
    title: 'Online job, task or investment scam',
    timeCritical: true,
    steps: [
      { say: 'Stop paying. No real job asks you to pay to earn or to unlock your earnings.', detail: 'Stop all further payments, including "tax" or "unlock" fees.' },
      { say: 'Leave the group, but take screenshots of the chats and payment details first.', detail: 'Preserve evidence: chats, group names, UPI IDs, website links.' },
      { say: 'Call one nine three zero and report the payments.', detail: 'Call 1930 and file on cybercrime.gov.in with all transaction IDs.' },
      { say: 'Ask your bank to flag the transfers as fraud.', detail: 'Ask your bank to raise a fraud dispute.' },
    ],
  },
  other: {
    title: 'Other or not sure yet',
    timeCritical: false,
    steps: [
      { say: 'Don\'t share any more codes, PINs or passwords with anyone who contacts you.', detail: 'Share no OTP/PIN/password with anyone.' },
      { say: 'Save screenshots of the messages, numbers and links involved.', detail: 'Preserve evidence.' },
      { say: 'If money is involved, call one nine three zero. Otherwise you can report it on cybercrime dot gov dot in.', detail: 'Money involved: call 1930. Otherwise report on cybercrime.gov.in.' },
    ],
  },
};

export const CATEGORIES = Object.keys(PLAYBOOKS);

export function getPlaybook(category) {
  return PLAYBOOKS[category] || PLAYBOOKS.other;
}
