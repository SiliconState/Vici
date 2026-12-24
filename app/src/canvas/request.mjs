/** Both the address and the editor take a whole request or none of it. */
export const MOST = 100_000;
export const tooLong = (text) => `That is ${text.length.toLocaleString()} characters long. A request can have ${MOST.toLocaleString()}.`;
export function linkedRequest(encoded) {
  let make;
  try { make = decodeURIComponent(encoded).trim(); }
  catch { return { problem: 'That request link is incomplete. Paste the full request instead.' }; }
  if (make.length > MOST) return { problem: `${tooLong(make)} Shorten it and paste it instead.` };
  return make ? { make } : null;
}
