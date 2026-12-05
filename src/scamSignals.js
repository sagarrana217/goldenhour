// Deterministic red-flag matcher. The model calls this when a caller is unsure
// whether something was a scam, so the verdict is grounded in known patterns
// instead of the model's guess. Includes common romanised Hindi phrasing.

const SIGNALS = [
  { id: 'authority', label: 'Claims to be police, CBI, customs, TRAI, RBI or a court', weight: 3,
    re: /\b(police|cbi|ncb|customs|trai|rbi|enforcement directorate|\bed\b|court|cyber cell|narcotics|income tax|thana)\b/i },
  { id: 'digital_arrest', label: '"Digital arrest" or being kept on a video call', weight: 5,
    re: /(digital arrest|video call|skype|stay on (the )?call|don'?t (leave|disconnect)|camera on)/i },
  { id: 'parcel', label: 'Parcel or courier with illegal items in your name', weight: 3,
    re: /(parcel|courier|fedex|dhl|package).{0,40}(drugs|illegal|passport|seized|mdma)|(drugs|illegal).{0,40}(parcel|courier)/i },
  { id: 'secrecy', label: 'Told not to tell anyone', weight: 3,
    re: /(don'?t tell|do not tell|keep (it )?secret|kisi ko mat|kisi ko na)/i },
  { id: 'credential', label: 'Asked for OTP, PIN, CVV or password', weight: 4,
    re: /\b(otp|pin|cvv|password|passcode|verification code)\b/i },
  { id: 'remote', label: 'Asked to install a screen-sharing app', weight: 4,
    re: /(anydesk|teamviewer|quick ?support|rustdesk|screen ?shar)/i },
  { id: 'safe_account', label: 'Asked to move money to a "safe" or verification account', weight: 5,
    re: /(safe account|secure account|verification account|rbi account|transfer.{0,20}(verify|check)|paisa bhejo)/i },
  { id: 'urgency', label: 'Pressure to act right now', weight: 1,
    re: /(immediately|right now|urgent|within (an? )?hour|turant|abhi ke abhi|or else|last chance)/i },
  { id: 'kyc', label: 'KYC update, account block or SIM disconnection threat', weight: 3,
    re: /(kyc|account (will be )?(blocked|suspended|closed)|sim (will be )?(blocked|disconnected)|electricity (bill|connection))/i },
  { id: 'refund', label: 'Refund, cashback, prize or lottery you didn\'t expect', weight: 3,
    re: /(refund|cash ?back|lottery|prize|lucky draw|kbc|won)/i },
  { id: 'collect_request', label: 'Asked to scan a QR code or enter UPI PIN to receive money', weight: 4,
    re: /(scan.{0,20}(qr|code).{0,30}(receive|get)|pin.{0,20}(receive|get) money|collect request)/i },
  { id: 'task_job', label: 'Paid tasks (likes, reviews) or work-from-home job needing a deposit', weight: 4,
    re: /(like (youtube|videos)|rate (hotels|products)|task|part[- ]time job|work from home|telegram group|prepaid task)/i },
  { id: 'investment', label: 'Guaranteed or very high returns', weight: 3,
    re: /(guaranteed (return|profit)|double (your|the) money|\d{2,3}\s?% (return|profit)|trading (app|group)|ipo allotment)/i },
  { id: 'sextortion', label: 'Threat to leak private photos or video', weight: 4,
    re: /(nude|naked|private (photo|video)|leak|morphed|viral kar)/i },
];

export function checkScamSignals(description) {
  const text = String(description || '');
  const hits = SIGNALS.filter((s) => s.re.test(text));
  const score = hits.reduce((a, s) => a + s.weight, 0);
  const risk = score >= 7 ? 'very likely a scam' : score >= 4 ? 'likely a scam' : score >= 1 ? 'some warning signs' : 'no known pattern matched';
  return { risk, score, signals: hits.map((h) => h.label) };
}
