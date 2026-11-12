/**
 * Master Locales Registry for Tonygists App Store
 */
import { fr } from "./fr";
import { es } from "./es";
import { pt } from "./pt";
import { ar } from "./ar";
import { yo } from "./yo";
import { ha } from "./ha";
import { ig } from "./ig";
import { pcm } from "./pcm";
import { edo } from "./edo";
import { tiv } from "./tiv";
import { efi } from "./efi";
import { ful } from "./ful";
import { kau } from "./kau";

export const DICTIONARIES: Record<string, Record<string, string>> = {
  fr,
  es,
  pt,
  ar,
  yo,
  ha,
  ig,
  pcm,
  edo,
  bin: edo,
  tiv,
  efi,
  ful,
  fuv: ful,
  kau,
  kr: kau
};

export { fr, es, pt, ar, yo, ha, ig, pcm, edo, tiv, efi, ful, kau };
