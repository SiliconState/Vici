// The typeface of the house: Geist, by Vercel and basement.studio, under the SIL Open Font License (fonts/OFL.txt).
// The pages load it from beside them. A sealed tool can load nothing, so for tools the same files are written into the page itself (see build.mjs).
const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const MORE = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF';
export const FONTS = [['Geist', 'geist.woff2', LATIN], ['Geist', 'geist-more.woff2', MORE], ['Geist Mono', 'mono.woff2', LATIN], ['Geist Mono', 'mono-more.woff2', MORE]];
/** The rules that name them. `at` says where a file is found: an address beside the page, or the file itself as an address. */
export const facesOf = (at) => FONTS.map(([family, file, range]) => `@font-face{font-family:"${family}";font-weight:300 800;font-display:block;src:url(${at(file)}) format("woff2");unicode-range:${range}}`).join('');
