// What there is to download, in the order most people need it. The files are those of a release at GitHub; release.mjs compares the sizes with what was built.
import { NAME, SOURCE } from '../name.mjs';
const short = NAME.toLowerCase();
export const RELEASE = `${SOURCE}/releases/latest`;
/** [which, the system, what else to know, the file, MB] */
export const DOWNLOADS = [
  ['windows', 'Windows', '10 or 11', `${short}-windows-x64.exe`, 89],
  ['mac-arm', 'Mac with an Apple chip', 'M1 and later', `${short}-macos-arm64.zip`, 38],
  ['mac-intel', 'Mac with an Intel chip', 'before M1', `${short}-macos-x64.zip`, 39],
  ['linux', 'Linux', 'most computers, also inside Windows (WSL)', `${short}-linux-x64`, 126],
  ['linux-arm', 'Linux on ARM', '64-bit, such as a Raspberry Pi 4 or 5', `${short}-linux-arm64`, 124],
  ['chrome', 'Chrome extension', 'with a small Linux inside', `${short}-extension.zip`, 20],
];
/** The small machine: it keeps sealed copies and cannot read them. */
export const SEALED = [['x64', `holder-linux-x64`], ['64-bit ARM', `holder-linux-arm64`], ['32-bit ARM', `holder-linux-armv7`]];
export const at = (file) => `${RELEASE}/download/${file}`;
/** How one opens it there, in as few steps as it takes. Every second part of a step is something to type. The programs have no certificate yet, so two systems warn first. */
export function steps(id, file) {
  const opens = `${NAME} opens in a window of its own.`; if (id === 'windows') return ['Check the download before opening it. No administrator rights are needed.', 'This build is unsigned. “More info” shows the publisher. If Windows blocks it or you cannot verify it, use the browser instead.', opens];
  if (id.startsWith('mac')) return ['Unpack it, and open the app in it.', 'macOS does not know it yet: in System Settings, under Privacy & Security, press “Open Anyway”.', opens];
  if (id === 'chrome') return ['Unpack it into a folder that can stay. A newer version goes into the same folder, because your canvases belong to it.', ['Open ', 'chrome://extensions', ' and switch on Developer mode.'], 'Choose “Load unpacked” and pick that folder. If you have it already, press the round arrow on its card.']; // Chrome makes out who an unpacked extension is by where it lies
  return [['Let it run: ', `chmod +x ${file}`], ['Start it: ', `./${file}`], `${opens} From WSL, that is one of Windows.`];
}
/** What this computer is, as far as its browser says. A phone or a tablet runs none of these. */
export async function which({ userAgent = '', userAgentData: more, maxTouchPoints = 0 } = navigator) {
  if (/android|iphone|ipad|ipod/i.test(userAgent) || (/macintosh/i.test(userAgent) && maxTouchPoints > 1)) return 'phone'; if (/\bCrOS\b/.test(userAgent)) return 'chrome'; if (/windows/i.test(userAgent)) return 'windows';
  const { architecture: a = '' } = (await more?.getHighEntropyValues?.(['architecture']).catch(() => null)) ?? {}; if (/macintosh|mac os/i.test(userAgent)) return /x86/i.test(a) ? 'mac-intel' : 'mac-arm'; if (/linux|x11/i.test(userAgent)) return /arm/i.test(a) || /aarch64|arm64/i.test(userAgent) ? 'linux-arm' : 'linux'; return null;
}
