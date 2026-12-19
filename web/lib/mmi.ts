export type ShakeCell = { h3: string; mmi: number; mmiClass: number };
export type Province = { name: string; lat: number; lng: number; centerMmi: number | null; centerMmiClass: number | null };

export const mmiColor = (c: number) =>
  c >= 8 ? "#b0001e" : c === 7 ? "#ff3b30" : c === 6 ? "#ff8a00" : c === 5 ? "#c9b037" : "#3a4656";

const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
export const roman = (n: number | null) => (n ? ROMAN[n] : "—");
