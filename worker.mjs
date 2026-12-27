// SPDX-License-Identifier: AGPL-3.0-only
import { DurableObject } from "cloudflare:workers";
import { hevyAlarm, personalDiary, serve } from "./edge.mjs";

export class Diary extends DurableObject {
  async alarm() {
    await hevyAlarm(this.env, this.ctx.storage);
  }
  fetch(request) {
    // One object for the entire diary. Never select a different store by URL.
    const origin = new URL(request.url).origin;
    if (this.origin !== origin) {
      this.handle = personalDiary(
        { ...this.env, FORM_ORIGIN: origin },
        this.ctx.storage,
      );
      this.origin = origin;
    }
    return this.handle(request);
  }
}
export default { fetch: serve };
