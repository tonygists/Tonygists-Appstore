/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * Developed by Tonygists
 *
 * Universal Null-Safe String Helper
 */

/**
 * Safely trims any value.
 * - Returns trimmed string if input is a string
 * - Returns stringified trimmed value if input is a number or boolean
 * - Returns "" for null, undefined, objects, or invalid types
 */
export function safeTrim(value: any): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value).trim();
  return "";
}

export default safeTrim;
