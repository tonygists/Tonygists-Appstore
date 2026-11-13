/**
 * Pure TypeScript Android APK Binary Analyzer
 * Extracts AndroidManifest.xml (AXML), packageName, versionName, versionCode,
 * minSdkVersion, targetSdkVersion, permissions, app label, launcher icon, and SHA-256
 * using standard Web APIs (compatible with both Browser and Cloudflare Workers).
 */

import { formatBytes, parseVersionFromName, isWebApkPackage } from "./apkUtils";

export interface ExtractedApkMetadata {
  appName: string;
  packageName: string;
  version: string;
  versionName: string;
  versionCode: number;
  minAndroid: string;
  targetAndroid: string;
  minSdkVersion?: number;
  targetSdkVersion?: number;
  apkSize: string;
  fileSizeBytes: number;
  apkSha256: string;
  permissionsRequired: string[];
  iconUrl: string;
  isWebApk: boolean;
  source: "binary_manifest" | "filename_fallback";
}

const ANDROID_VERSION_NAMES: Record<number, string> = {
  21: "5.0 (Lollipop)",
  22: "5.1 (Lollipop)",
  23: "6.0 (Marshmallow)",
  24: "7.0 (Nougat)",
  25: "7.1 (Nougat)",
  26: "8.0 (Oreo)",
  27: "8.1 (Oreo)",
  28: "9.0 (Pie)",
  29: "10 (Q)",
  30: "11 (R)",
  31: "12 (S)",
  32: "12L (S_V2)",
  33: "13 (Tiramisu)",
  34: "14 (UpsideDownCake)",
  35: "15 (VanillaIceCream)",
  36: "16 (Baklava)"
};

export function getAndroidVersionLabel(sdk?: number | null): string {
  if (!sdk || isNaN(sdk)) return "";
  const label = ANDROID_VERSION_NAMES[sdk];
  if (label) return `Android ${label} (API ${sdk})`;
  return `Android API ${sdk}`;
}

interface ZipEntry {
  filename: string;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

type ByteReader = {
  size: number;
  readSlice: (start: number, end: number) => Promise<Uint8Array>;
};

function makeBufferReader(buf: Uint8Array): ByteReader {
  return {
    size: buf.byteLength,
    readSlice: async (start: number, end: number) => buf.subarray(Math.max(0, start), Math.min(buf.byteLength, end))
  };
}

function makeBlobReader(blob: Blob): ByteReader {
  return {
    size: blob.size,
    readSlice: async (start: number, end: number) => {
      const clampedStart = Math.max(0, start);
      const clampedEnd = Math.min(blob.size, end);
      const ab = await blob.slice(clampedStart, clampedEnd).arrayBuffer();
      return new Uint8Array(ab);
    }
  };
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

function readInt32LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24);
}

async function parseZipEntries(reader: ByteReader): Promise<ZipEntry[]> {
  const tailLen = Math.min(reader.size, 65536 + 22);
  const tailStart = reader.size - tailLen;
  const tail = await reader.readSlice(tailStart, reader.size);

  // Locate End of Central Directory (PK\x05\x06)
  let eocdOffset = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Invalid APK/ZIP archive (EOCD record missing).");
  }

  const cdSize = readUint32LE(tail, eocdOffset + 12);
  const cdOffset = readUint32LE(tail, eocdOffset + 16);
  const totalEntries = readUint16LE(tail, eocdOffset + 10);

  if (cdOffset + cdSize > reader.size) {
    throw new Error("Corrupted ZIP central directory.");
  }

  const cdBytes = await reader.readSlice(cdOffset, cdOffset + cdSize);
  const decoder = new TextDecoder("utf-8", { fatal: false });
  const entries: ZipEntry[] = [];
  let cursor = 0;

  while (cursor + 46 <= cdBytes.byteLength && entries.length < totalEntries + 10) {
    if (cdBytes[cursor] !== 0x50 || cdBytes[cursor + 1] !== 0x4b || cdBytes[cursor + 2] !== 0x01 || cdBytes[cursor + 3] !== 0x02) {
      break;
    }
    const compressionMethod = readUint16LE(cdBytes, cursor + 10);
    const compressedSize = readUint32LE(cdBytes, cursor + 20);
    const uncompressedSize = readUint32LE(cdBytes, cursor + 24);
    const nameLen = readUint16LE(cdBytes, cursor + 28);
    const extraLen = readUint16LE(cdBytes, cursor + 30);
    const commentLen = readUint16LE(cdBytes, cursor + 32);
    const localHeaderOffset = readUint32LE(cdBytes, cursor + 42);

    const filename = decoder.decode(cdBytes.subarray(cursor + 46, cursor + 46 + nameLen));
    entries.push({
      filename,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset
    });

    cursor += 46 + nameLen + extraLen + commentLen;
  }

  return entries;
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("DecompressionStream API not supported in this runtime.");
  }
  const ds = new DecompressionStream("deflate-raw");
  const writer = ds.writable.getWriter();
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  writer.write(copy).catch(() => {});
  writer.close().catch(() => {});
  const ab = await new Response(ds.readable).arrayBuffer();
  return new Uint8Array(ab);
}

async function extractZipEntryBytes(reader: ByteReader, entry: ZipEntry): Promise<Uint8Array> {
  const lfh = await reader.readSlice(entry.localHeaderOffset, entry.localHeaderOffset + 30);
  if (lfh.byteLength < 30 || lfh[0] !== 0x50 || lfh[1] !== 0x4b || lfh[2] !== 0x03 || lfh[3] !== 0x04) {
    throw new Error(`Invalid local file header for ${entry.filename}`);
  }
  const nameLen = readUint16LE(lfh, 26);
  const extraLen = readUint16LE(lfh, 28);
  const dataStart = entry.localHeaderOffset + 30 + nameLen + extraLen;
  const raw = await reader.readSlice(dataStart, dataStart + entry.compressedSize);

  if (entry.compressionMethod === 0) {
    return raw;
  }
  if (entry.compressionMethod === 8) {
    return await inflateRawBytes(raw);
  }
  throw new Error(`Unsupported ZIP compression method ${entry.compressionMethod} for ${entry.filename}`);
}

interface StringPoolResult {
  strings: string[];
  byteLength: number;
}

function parseAxmlStringPool(data: Uint8Array, chunkStart: number): StringPoolResult {
  const chunkSize = readUint32LE(data, chunkStart + 4);
  const stringCount = readUint32LE(data, chunkStart + 8);
  const flags = readUint32LE(data, chunkStart + 16);
  const stringsStart = readUint32LE(data, chunkStart + 20);
  const isUtf8 = (flags & (1 << 8)) !== 0;

  const offsetsStart = chunkStart + 28;
  const poolDataStart = chunkStart + stringsStart;
  const utf8Decoder = new TextDecoder("utf-8", { fatal: false });
  const utf16Decoder = new TextDecoder("utf-16le", { fatal: false });

  const strings: string[] = [];
  for (let i = 0; i < stringCount; i++) {
    const strOffset = readUint32LE(data, offsetsStart + i * 4);
    let pos = poolDataStart + strOffset;
    if (pos >= data.byteLength) {
      strings.push("");
      continue;
    }

    if (isUtf8) {
      // UTF-16 char len (1-2 bytes)
      let len16 = data[pos++];
      if (len16 & 0x80) {
        pos++;
      }
      // UTF-8 byte len (1-2 bytes)
      let byteLen = data[pos++];
      if (byteLen & 0x80) {
        byteLen = ((byteLen & 0x7f) << 8) | data[pos++];
      }
      strings.push(utf8Decoder.decode(data.subarray(pos, Math.min(data.byteLength, pos + byteLen))));
    } else {
      let charLen = readUint16LE(data, pos);
      pos += 2;
      if (charLen & 0x8000) {
        charLen = ((charLen & 0x7fff) << 16) | readUint16LE(data, pos);
        pos += 2;
      }
      strings.push(utf16Decoder.decode(data.subarray(pos, Math.min(data.byteLength, pos + charLen * 2))));
    }
  }

  return { strings, byteLength: chunkSize };
}

interface AxmlManifestInfo {
  packageName?: string;
  versionName?: string;
  versionCode?: number;
  minSdkVersion?: number;
  targetSdkVersion?: number;
  appLabel?: string;
  appLabelResId?: number;
  iconResId?: number;
  iconPath?: string;
  permissions: string[];
}

function parseBinaryAndroidManifest(data: Uint8Array): AxmlManifestInfo {
  const info: AxmlManifestInfo = { permissions: [] };
  if (data.byteLength < 8) return info;

  const fileType = readUint16LE(data, 0);
  if (fileType !== 0x0003) {
    // Plaintext XML fallback just in case
    try {
      const txt = new TextDecoder("utf-8").decode(data);
      if (txt.includes("<manifest")) {
        const pkg = txt.match(/package\s*=\s*"([^"]+)"/)?.[1];
        const vCode = txt.match(/versionCode\s*=\s*"([^"]+)"/)?.[1];
        const vName = txt.match(/versionName\s*=\s*"([^"]+)"/)?.[1];
        if (pkg) info.packageName = pkg;
        if (vCode) info.versionCode = parseInt(vCode, 10) || undefined;
        if (vName) info.versionName = vName;
      }
    } catch {}
    return info;
  }

  let strings: string[] = [];
  let resIds: number[] = [];
  let offset = readUint16LE(data, 2); // usually 8

  while (offset + 8 <= data.byteLength) {
    const chunkType = readUint16LE(data, offset);
    const headerSize = readUint16LE(data, offset + 2);
    const chunkSize = readUint32LE(data, offset + 4);
    if (chunkSize < 8 || offset + chunkSize > data.byteLength) break;

    if (chunkType === 0x0001) {
      const pool = parseAxmlStringPool(data, offset);
      strings = pool.strings;
    } else if (chunkType === 0x0180) {
      const count = Math.floor((chunkSize - 8) / 4);
      resIds = [];
      for (let i = 0; i < count; i++) {
        resIds.push(readUint32LE(data, offset + 8 + i * 4));
      }
    } else if (chunkType === 0x0102) {
      // RES_XML_START_ELEMENT_TYPE
      const nameIdx = readInt32LE(data, offset + 20);
      const attrStart = readUint16LE(data, offset + 24);
      const attrSize = readUint16LE(data, offset + 26) || 20;
      const attrCount = readUint16LE(data, offset + 28);
      const tagName = nameIdx >= 0 && nameIdx < strings.length ? strings[nameIdx] : "";

      const getAttr = (targetName: string, targetResId?: number): { str?: string; num?: number; resId?: number; rawType: number } | null => {
        for (let i = 0; i < attrCount; i++) {
          const aOff = offset + headerSize + attrStart + i * attrSize;
          if (aOff + 20 > data.byteLength) break;
          const attrNameIdx = readInt32LE(data, aOff + 4);
          const rawValueIdx = readInt32LE(data, aOff + 8);
          const dataType = data[aOff + 15];
          const dataVal = readUint32LE(data, aOff + 16);
          const attrName = attrNameIdx >= 0 && attrNameIdx < strings.length ? strings[attrNameIdx] : "";
          const mappedResId = attrNameIdx >= 0 && attrNameIdx < resIds.length ? resIds[attrNameIdx] : 0;

          if (attrName === targetName || (targetResId && mappedResId === targetResId)) {
            if (dataType === 0x03 && dataVal < strings.length) {
              return { str: strings[dataVal], rawType: dataType };
            }
            if (rawValueIdx >= 0 && rawValueIdx < strings.length && dataType !== 0x01 && dataType !== 0x10 && dataType !== 0x11) {
              return { str: strings[rawValueIdx], num: readInt32LE(data, aOff + 16), rawType: dataType };
            }
            if (dataType === 0x01) {
              return { resId: dataVal, rawType: dataType };
            }
            if (dataType === 0x10 || dataType === 0x11 || dataType === 0x12) {
              return { num: readInt32LE(data, aOff + 16), rawType: dataType };
            }
            return { num: dataVal, str: rawValueIdx >= 0 && rawValueIdx < strings.length ? strings[rawValueIdx] : undefined, rawType: dataType };
          }
        }
        return null;
      };

      if (tagName === "manifest") {
        const pkg = getAttr("package");
        if (pkg?.str) info.packageName = pkg.str.trim();

        const vCode = getAttr("versionCode", 0x0101021b);
        if (vCode?.num !== undefined && vCode.num > 0) info.versionCode = vCode.num;
        else if (vCode?.str && !isNaN(Number(vCode.str))) info.versionCode = parseInt(vCode.str, 10);

        const vName = getAttr("versionName", 0x0101021c);
        if (vName?.str) info.versionName = vName.str.trim();
        else if (vName?.num !== undefined && vName.num > 0) info.versionName = String(vName.num);
      } else if (tagName === "uses-sdk") {
        const minSdk = getAttr("minSdkVersion", 0x0101020c);
        if (minSdk?.num !== undefined && minSdk.num > 0) info.minSdkVersion = minSdk.num;
        else if (minSdk?.str && !isNaN(Number(minSdk.str))) info.minSdkVersion = parseInt(minSdk.str, 10);

        const targetSdk = getAttr("targetSdkVersion", 0x01010270);
        if (targetSdk?.num !== undefined && targetSdk.num > 0) info.targetSdkVersion = targetSdk.num;
        else if (targetSdk?.str && !isNaN(Number(targetSdk.str))) info.targetSdkVersion = parseInt(targetSdk.str, 10);
      } else if (tagName === "uses-permission" || tagName === "uses-permission-sdk-23") {
        const perm = getAttr("name", 0x01010003);
        if (perm?.str && !info.permissions.includes(perm.str)) {
          info.permissions.push(perm.str);
        }
      } else if (tagName === "application") {
        const label = getAttr("label", 0x01010001);
        if (label?.str && !label.str.startsWith("@")) {
          info.appLabel = label.str.trim();
        } else if (label?.resId) {
          info.appLabelResId = label.resId;
        }

        const icon = getAttr("icon", 0x01010002);
        if (icon?.str && (icon.str.endsWith(".png") || icon.str.endsWith(".webp") || icon.str.endsWith(".jpg"))) {
          info.iconPath = icon.str;
        } else if (icon?.resId) {
          info.iconResId = icon.resId;
        }
      }
    }

    offset += chunkSize;
  }

  return info;
}

/**
 * Resolves simple string values from resources.arsc string pool when application label is a resource ID,
 * or extracts launcher icon paths referenced inside resources.arsc.
 */
function scanResourcesArsc(arscData: Uint8Array): { appLabel?: string; iconCandidates: string[] } {
  const iconCandidates: string[] = [];
  if (arscData.byteLength < 12 || readUint16LE(arscData, 0) !== 0x0002) {
    return { iconCandidates };
  }

  let strings: string[] = [];
  let offset = readUint16LE(arscData, 2); // header size (usually 12)
  while (offset + 8 <= arscData.byteLength) {
    const chunkType = readUint16LE(arscData, offset);
    const chunkSize = readUint32LE(arscData, offset + 4);
    if (chunkSize < 8 || offset + chunkSize > arscData.byteLength) break;

    if (chunkType === 0x0001) {
      const pool = parseAxmlStringPool(arscData, offset);
      strings = pool.strings;
      break;
    }
    offset += chunkSize;
  }

  for (const s of strings) {
    if (
      (s.startsWith("res/") || s.startsWith("r/")) &&
      (s.endsWith(".png") || s.endsWith(".webp")) &&
      (s.includes("ic_launcher") || s.includes("app_icon") || s.includes("icon") || s.includes("logo"))
    ) {
      iconCandidates.push(s);
    }
  }

  return { iconCandidates };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function computeSha256Hex(fileOrBuf: Blob | Uint8Array): Promise<string> {
  try {
    let ab: ArrayBuffer;
    if (fileOrBuf instanceof Uint8Array) {
      const copy = new Uint8Array(fileOrBuf.byteLength);
      copy.set(fileOrBuf);
      ab = copy.buffer;
    } else {
      ab = await fileOrBuf.arrayBuffer();
    }
    const digest = await crypto.subtle.digest("SHA-256", ab);
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return "";
  }
}

export async function analyzeApkBinary(
  input: File | Blob | Uint8Array,
  originalFileName: string = "application.apk"
): Promise<ExtractedApkMetadata> {
  const reader = input instanceof Uint8Array ? makeBufferReader(input) : makeBlobReader(input);
  const fileSizeBytes = reader.size;
  const apkSize = formatBytes(fileSizeBytes);
  const fnParsed = parseVersionFromName(originalFileName);

  const fallbackCleanName = originalFileName
    .replace(/\.apk$/i, "")
    .replace(/_[pP]_[^_]+/g, "")
    .replace(/_[vV]_?[vV]?\d[\d._-]*/g, "")
    .replace(/[-_]+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase()) || "Android App";

  const shaPromise = computeSha256Hex(input);

  let manifestInfo: AxmlManifestInfo = { permissions: [] };
  let iconDataUrl = "";
  let source: "binary_manifest" | "filename_fallback" = "filename_fallback";

  try {
    const entries = await parseZipEntries(reader);
    const manifestEntry = entries.find(e => e.filename === "AndroidManifest.xml");
    if (manifestEntry) {
      const manifestBytes = await extractZipEntryBytes(reader, manifestEntry);
      manifestInfo = parseBinaryAndroidManifest(manifestBytes);
      if (manifestInfo.packageName || manifestInfo.versionName || manifestInfo.versionCode) {
        source = "binary_manifest";
      }
    }

    // Extract highest-resolution launcher icon PNG/WEBP from APK ZIP entries
    let candidateIcons: ZipEntry[] = [];
    if (manifestInfo.iconPath) {
      const exact = entries.find(e => e.filename === manifestInfo.iconPath);
      if (exact) candidateIcons.push(exact);
    }

    if (candidateIcons.length === 0) {
      const arscEntry = entries.find(e => e.filename === "resources.arsc");
      if (arscEntry && arscEntry.uncompressedSize < 8 * 1024 * 1024) {
        try {
          const arscBytes = await extractZipEntryBytes(reader, arscEntry);
          const arscScan = scanResourcesArsc(arscBytes);
          if (arscScan.iconCandidates.length > 0) {
            const set = new Set(arscScan.iconCandidates);
            candidateIcons = entries.filter(e => set.has(e.filename));
          }
        } catch {}
      }
    }

    if (candidateIcons.length === 0) {
      candidateIcons = entries.filter(e =>
        (e.filename.endsWith(".png") || e.filename.endsWith(".webp")) &&
        (e.filename.includes("ic_launcher") || e.filename.includes("app_icon")) &&
        !e.filename.includes("foreground") &&
        !e.filename.includes("background")
      );
    }

    if (candidateIcons.length > 0) {
      const dpiRank = (name: string) => {
        if (name.includes("xxxhdpi")) return 5;
        if (name.includes("xxhdpi")) return 4;
        if (name.includes("xhdpi")) return 3;
        if (name.includes("hdpi")) return 2;
        if (name.includes("mdpi")) return 1;
        return 0;
      };
      candidateIcons.sort((a, b) => {
        const rankDiff = dpiRank(b.filename) - dpiRank(a.filename);
        if (rankDiff !== 0) return rankDiff;
        return b.uncompressedSize - a.uncompressedSize;
      });

      const bestIcon = candidateIcons[0];
      if (bestIcon && bestIcon.uncompressedSize > 0 && bestIcon.uncompressedSize < 2 * 1024 * 1024) {
        try {
          const iconBytes = await extractZipEntryBytes(reader, bestIcon);
          const mime = bestIcon.filename.endsWith(".webp") ? "image/webp" : "image/png";
          iconDataUrl = `data:${mime};base64,${uint8ToBase64(iconBytes)}`;
        } catch {}
      }
    }
  } catch (err) {
    console.warn("[APK Binary Parser] Falling back to filename inspection:", err);
  }

  const apkSha256 = await shaPromise;
  const packageName = manifestInfo.packageName || `com.tonygists.${fallbackCleanName.toLowerCase().replace(/[^a-z0-9]/g, "") || "app"}`;
  const isWebApk = isWebApkPackage(packageName);

  // Use binary manifest version details authoritatively when present; fallback to filename pattern
  let versionName = manifestInfo.versionName || fnParsed.versionName || "1.0.0";
  let versionCode = manifestInfo.versionCode && manifestInfo.versionCode > 0
    ? manifestInfo.versionCode
    : (fnParsed.versionCode || 1);

  // If binary manifest lacked versionName/versionCode or carried default 1.0/1 while filename explicitly specifies a version (e.g. V_v2.1)
  if ((!manifestInfo.versionName || manifestInfo.versionName === "1.0" || manifestInfo.versionName === "1.0.0") &&
      fnParsed.versionName && fnParsed.versionName !== "1.0.0") {
    versionName = fnParsed.versionName;
  }
  if ((!manifestInfo.versionCode || manifestInfo.versionCode <= 1) &&
      fnParsed.versionCode && fnParsed.versionCode > 1) {
    versionCode = fnParsed.versionCode;
  }

  const appName = manifestInfo.appLabel || fallbackCleanName;
  const minAndroid = getAndroidVersionLabel(manifestInfo.minSdkVersion) || "Android 8.0 (Oreo)";
  const targetAndroid = getAndroidVersionLabel(manifestInfo.targetSdkVersion) || "Android 14 (U)";

  return {
    appName,
    packageName,
    version: versionName,
    versionName,
    versionCode,
    minAndroid,
    targetAndroid,
    minSdkVersion: manifestInfo.minSdkVersion,
    targetSdkVersion: manifestInfo.targetSdkVersion,
    apkSize,
    fileSizeBytes,
    apkSha256,
    permissionsRequired: manifestInfo.permissions.length > 0 ? manifestInfo.permissions : ["android.permission.INTERNET"],
    iconUrl: iconDataUrl,
    isWebApk,
    source
  };
}
