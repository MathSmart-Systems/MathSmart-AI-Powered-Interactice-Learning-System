"use server";

import { readHistory } from "./progress-data.js";

export async function loadHistoryPage(category, page) {
  return readHistory(category, page);
}
