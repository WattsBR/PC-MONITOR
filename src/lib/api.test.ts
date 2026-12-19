import { expect, test } from "vitest";
import { guessDeviceName, isIOS } from "@/lib/api";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const IPAD_AS_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-S921B Build/UP1A) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36";

test("the home-screen icon is named apart from the browser (it has its own pairing on iPhone)", () => {
  expect(guessDeviceName(IPHONE, false)).toBe("iPhone");
  expect(guessDeviceName(IPHONE, true)).toBe("iPhone (Tela de Início)");
  expect(guessDeviceName(ANDROID, false)).toBe("SM-S921B");
});

test("iOS detection, including an iPad that reports itself as a Mac", () => {
  expect(isIOS(IPHONE, 5)).toBe(true);
  expect(isIOS(IPAD_AS_MAC, 5)).toBe(true);
  expect(isIOS(IPAD_AS_MAC, 0)).toBe(false); // a real Mac
  expect(isIOS(ANDROID, 5)).toBe(false);
});
