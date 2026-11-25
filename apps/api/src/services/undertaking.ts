/**
 * v136 — THE CONFIDENTIALITY UNDERTAKING every Driver App login signs before first use (the owner, 18 October: "as we
 * did for Puriflow Ops create a welcome section for the drivers app"; the undertaking itself: "all the information
 * … remains a property of Puriflow, should not be distributed, and necessary legal procedures will take if the
 * information is distributed"). It follows clauses 11 and 16.1 of Puriflow's contracts of employment, as Puriflow
 * Ops' does. A new VERSION asks everyone to sign again; the exact words signed are kept with each signature.
 */
export const UNDERTAKING = {
  version: '2026-10-18',
  title: 'Confidentiality undertaking',
  intro: 'Before you start, please read this carefully. It protects Puriflow, our customers and you.',
  points: [
    'Everything in the Puriflow Driver App belongs to Oammigje Investments (Pty) Ltd t/a Puriflow and is for Puriflow\'s business only.',
    'That includes every customer\'s name, address, phone number and record, the orders, routes, prices, payments, photos, signatures and documents, and the app itself.',
    'Use it only as your work needs. Do not copy, screenshot, photograph, forward, post or otherwise share any of it with anyone outside Puriflow: not other companies, customers, former colleagues, friends or family, and not on social media or any public platform.',
    'Customers\' personal information is protected by the Protection of Personal Information Act (POPIA). Use it only for the reason it was given to Puriflow, and keep it safe.',
    'This is part of your duty of confidentiality under clauses 11 and 16.1 of your contract of employment, and it continues after your employment ends.',
    'Sharing Puriflow\'s information with anyone outside Puriflow without permission is serious misconduct. Puriflow may take disciplinary action under its disciplinary code, which can lead to dismissal, and may take legal action to protect its interests.',
    'If something is shared by mistake, or you think someone has seen what they should not, tell your manager straight away.',
    'What you do in the app is recorded under your name, including where the van is while you are on duty, and the owner of Puriflow can see the passwords used to sign in. Do not use a password you use anywhere else.'
  ],
  confirm: 'I have read and understood this undertaking, and I agree to keep Puriflow\'s information confidential.'
} as const;

export const undertakingText = () => [UNDERTAKING.title, UNDERTAKING.intro, ...UNDERTAKING.points.map((p, i) => `${i + 1}. ${p}`),
  UNDERTAKING.confirm].join('\n\n');

export function signerNameProblem(name: string): string | null {
  const v = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (v.length < 4 || v.split(' ').length < 2) return 'Type your first name and surname.';
  if (v.length > 120) return 'That name is too long.';
  if (!/^[\p{L}][\p{L}'’.\- ]+$/u.test(v)) return 'Use letters only.';
  return null;
}
