import { approach } from '../flight/mixer';

const DOOR_TIME = 0.45, HOLD = 0.7; // seconds

/** The payload bay: doors, one package, and a new package once the doors have closed after a drop. */
export class Bay {
  door = 0; // 0 closed, 1 open
  loaded = true;
  dropping = false;
  wantOpen = false;
  private hold = 0;

  /** Seconds from the command until the package leaves. */
  get wait() { return (1 - this.door) * DOOR_TIME; }
  toggle() { if (!this.dropping) this.wantOpen = !this.wantOpen; }

  drop() {
    if (this.dropping) return false;
    this.dropping = this.wantOpen = true; this.hold = 0;
    return true;
  }

  /** Returns true in the one step in which the package leaves. */
  update(dt: number) {
    this.door = approach(this.door, this.wantOpen ? 1 : 0, dt / DOOR_TIME);
    if (!this.dropping) return false;
    if (this.loaded) { if (this.door < 1) return false; this.loaded = false; return true; }
    this.hold += dt;
    if (this.hold > HOLD) this.wantOpen = false;
    if (this.door === 0) { this.dropping = false; this.loaded = true; }
    return false;
  }
}
