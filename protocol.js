/**
 * OPOv1 (OnePlus / OPPO / Realme) BLE Protocol Helpers
 * Reference UUIDs from community reverse-engineering (cracked-oneplus-buds / open-oneplus-buds).
 * Note: Exact sub-commands and response layouts can vary slightly across Nord Buds 2 firmware revisions,
 * so the BLE Lab tab lets you inspect discovered services, send raw hex, and capture live RX logs.
 */

export const OPO_SERVICE_UUID = '0000079a-d102-11e1-9b23-00025b00a5a5';
export const OPO_WRITE_CHAR_UUID = '0100079a-d102-11e1-9b23-00025b00a5a5';
export const OPO_NOTIFY_CHAR_UUID = '0200079a-d102-11e1-9b23-00025b00a5a5';

// Standard Bluetooth SIG services useful to inspect alongside 079A
export const STANDARD_BATTERY_SERVICE_UUID = '0000180f-0000-1000-8000-00805f9b34fb';
export const STANDARD_BATTERY_LEVEL_UUID = '00002a19-0000-1000-8000-00805f9b34fb';
export const GOOGLE_FAST_PAIR_SERVICE_UUID = '0000fe2c-0000-1000-8000-00805f9b34fb';
export const DEVICE_INFO_SERVICE_UUID = '0000180a-0000-1000-8000-00805f9b34fb';

export const OPTIONAL_SERVICES = [
  OPO_SERVICE_UUID,
  STANDARD_BATTERY_SERVICE_UUID,
  GOOGLE_FAST_PAIR_SERVICE_UUID,
  DEVICE_INFO_SERVICE_UUID,
];

// Mandatory session handshake packets
export const HELLO_PACKET = new Uint8Array([0xaa, 0x07, 0x00, 0x00, 0x00, 0x01, 0x23, 0x00, 0x00, 0x12]);
export const REGISTER_PACKET = new Uint8Array([
  0xaa, 0x0c, 0x00, 0x00, 0x00, 0x85, 0x41, 0x05, 0x00, 0x00, 0xb5, 0x50, 0xa0, 0x69,
]);

// Category IDs
export const CAT_DEVICE_INFO = 0x03;
export const CAT_ANC = 0x04;
export const CAT_EQ = 0x05;
export const CAT_BATTERY = 0x06;

// ANC modes (verified live on OnePlus Nord Buds 2 / RFCOMM 1107)
export const ANC_MODE_BYTES = {
  anc: 0x01,
  transparency: 0x02,
  off: 0x04,
};

// EQ preset mappings (Sound Master EQ — verified from HeyMelody btsnoop on OnePlus Nord Buds 2)
export const EQ_PRESET_BYTES = {
  balanced: 0x00,
  bass: 0x01,
  bold: 0x02,
  serenade: 0x03,
  custom: 0x04,
};

export const EQ_BYTE_TO_PRESET = {
  0x00: 'balanced',
  0x01: 'bass',
  0x02: 'bold',
  0x03: 'serenade',
  0x04: 'custom',
};

// Real 6-band Custom1 frequencies from OnePlus Nord Buds 2 (22 01 / 18 04)
export const CUSTOM_EQ_FREQS = [62, 250, 1000, 4000, 8000, 16000];

let seqCounter = 1;

export function nextSeq() {
  seqCounter = (seqCounter + 1) & 0xff;
  if (seqCounter === 0) seqCounter = 1;
  return seqCounter;
}

/**
 * Builds an OPOv1 packet using the exact verified wire format:
 * AA [LEN] 00 00 [CAT] [SUB] [SEQ] [PAYLEN_LO] [PAYLEN_HI] [DATA...]
 */
export function buildOpoPacket(category, subCommand, data = []) {
  const seq = nextSeq();
  const payLen = data.length;
  const body = [
    category & 0xff,
    subCommand & 0xff,
    seq,
    payLen & 0xff,
    (payLen >> 8) & 0xff,
    ...data.map((b) => b & 0xff),
  ];
  const len = body.length + 2; // includes the two 0x00 header padding bytes
  return new Uint8Array([0xaa, len & 0xff, 0x00, 0x00, ...body]);
}

export function buildBatteryQueryPacket() {
  return buildOpoPacket(CAT_BATTERY, 0x01, []);
}

export function buildAncModePacket(mode) {
  const value = ANC_MODE_BYTES[mode] ?? ANC_MODE_BYTES.off;
  // Verified live on OnePlus Nord Buds 2 (RFCOMM 1107):
  //   AA 0A 00 00 04 04 [SEQ] 03 00 01 01 [VALUE] -> status 0x00 OK + push 03 01 01 [VALUE]
  return buildOpoPacket(CAT_ANC, 0x04, [0x01, 0x01, value]);
}

export function buildEqPresetPacket(preset) {
  // Verified from HeyMelody btsnoop (OnePlus Nord Buds 2, RFCOMM 1107):
  //   AA 08 00 00 06 04 [SEQ] 01 00 [00=Balanced, 01=Bass, 02=Bold, 03=Clear Vocals]
  const value = EQ_PRESET_BYTES[preset] ?? EQ_PRESET_BYTES.balanced;
  return buildOpoPacket(0x06, 0x04, [value]);
}

export function buildEqQueryPacket() {
  return buildOpoPacket(0x0f, 0x01, []);
}

export function buildBassWaveTogglePacket(enabled) {
  // Verified from HeyMelody btsnoop:
  //   AA 09 00 00 03 04 [SEQ] 02 00 1D [00=OFF, 01=ON]
  return buildOpoPacket(0x03, 0x04, [0x1d, enabled ? 0x01 : 0x00]);
}

export function buildBassWaveToggleQueryPacket() {
  return buildOpoPacket(0x0d, 0x01, [0x03, 0x05, 0x06, 0x1d]);
}

export function buildBassWavePacket(level) {
  // Verified from HeyMelody btsnoop (all 11 steps -5..+5 signed int8):
  //   AA 0A 00 00 1B 04 [SEQ] 03 00 FB 05 [INT8: FB..FF, 00..05]
  const clamped = Math.max(-5, Math.min(5, Math.round(level)));
  const byte = clamped < 0 ? (256 + clamped) & 0xff : clamped & 0xff;
  return buildOpoPacket(0x1b, 0x04, [0xfb, 0x05, byte]);
}

export function buildBassWaveQueryPacket() {
  return buildOpoPacket(0x24, 0x01, []);
}

export function buildCustomEqPacket(gains, nameStr = 'Custom1') {
  // Verified from HeyMelody btsnoop (15:12:18):
  //   AA 26 00 00 18 04 [SEQ] 1F 00 01 FA 06 00 [nameLen] [name...] 06 (freqLE16, gainInt8) * 6
  const cleanName = String(nameStr || 'Custom1').trim().slice(0, 16) || 'Custom1';
  const nameBytes = Array.from(new TextEncoder().encode(cleanName));
  const data = [0x01, 0xfa, 0x06, 0x00, nameBytes.length, ...nameBytes, CUSTOM_EQ_FREQS.length];
  for (let i = 0; i < CUSTOM_EQ_FREQS.length; i += 1) {
    const f = CUSTOM_EQ_FREQS[i];
    const g = Math.max(-6, Math.min(6, Math.round(Number(gains?.[i] ?? 0))));
    const gByte = g < 0 ? (256 + g) & 0xff : g & 0xff;
    data.push(f & 0xff, (f >> 8) & 0xff, gByte);
  }
  return buildOpoPacket(0x18, 0x04, data);
}

export function buildCustomEqQueryPacket() {
  return buildOpoPacket(0x22, 0x01, []);
}

export function buildGameModePacket(enabled) {
  // Feature switch 0x06 via 03 04 (emits live 04 02 event 0x05 [00|01] on Nord Buds 2)
  return buildOpoPacket(0x03, 0x04, [0x06, enabled ? 0x01 : 0x00]);
}

export function buildFeatureFlagsQueryPacket() {
  return buildOpoPacket(0x0d, 0x01, [0x03, 0x05, 0x06, 0x1d]);
}

// Verified live on OnePlus Nord Buds 2 (RFCOMM 1107) + HeyMelody btsnoop:
//   Read:  08 01 [02 03 01] -> 08 81 00 [CNT=0A] (side, 01, gesture, action) * CNT
//   Write: 01 04 [01, side, 01, gesture, action] -> 01 84 ... [STATUS=00 OK]
//   Hold cycle read: 0C 01 [02 01] -> 0C 81 00 [02 01 MASK] (00=None, 07=ANC/Off/Transparency)
export const GESTURE_ACTION_BYTE_TO_LABEL = {
  0x00: 'None',
  0x01: 'Play/Pause',
  0x03: 'Voice Assistant',
  0x05: 'Previous',
  0x06: 'Next',
  0x08: 'Noise control',
  0x0d: 'Switch devices',
};

export const GESTURE_LABEL_TO_ACTION_BYTE = {
  'None': 0x00,
  'Play/Pause': 0x01,
  'Voice Assistant': 0x03,
  'Previous': 0x05,
  'Next': 0x06,
  'Noise control': 0x08,
  'Noise cancellation / Off / Transparency': 0x08,
  'Switch devices': 0x0d,
};

export const GESTURE_KEY_TO_BYTE = {
  single: 0x01,
  double: 0x02,
  triple: 0x03,
  hold: 0x04,
  longHold: 0x06,
};

export const GESTURE_BYTE_TO_KEY = {
  0x01: 'single',
  0x02: 'double',
  0x03: 'triple',
  0x04: 'hold',
  0x06: 'longHold',
};

export function buildGestureQueryPacket() {
  return buildOpoPacket(0x08, 0x01, [0x02, 0x03, 0x01]);
}

export function buildHoldCycleQueryPacket() {
  return buildOpoPacket(0x0c, 0x01, [0x02, 0x01]);
}

export function buildHoldCycleSetPacket(mask) {
  // Verified live on OnePlus Nord Buds 2 (RFCOMM 1107):
  //   AA 0A 00 00 04 04 [SEQ] 03 00 02 01 [MASK] -> 04 84 00 OK + 0C 81 ... 02 01 [MASK]
  //   0x00 = None (disabled), 0x07 = Noise cancellation / Off / Transparency
  return buildOpoPacket(0x04, 0x04, [0x02, 0x01, mask & 0xff]);
}

export function buildGestureSetPacket(side, gestureKey, actionLabel) {
  const sideByte = side === 'right' ? 0x02 : 0x01;
  const gByte = GESTURE_KEY_TO_BYTE[gestureKey];
  const aByte = GESTURE_LABEL_TO_ACTION_BYTE[actionLabel];
  if (gByte === undefined || aByte === undefined) return null;
  return buildOpoPacket(0x01, 0x04, [0x01, sideByte, 0x01, gByte, aByte]);
}

export function holdCycleMaskToLabel(mask) {
  if (mask === 0x00) return 'None';
  if (mask === 0x07) return 'Noise cancellation / Off / Transparency';
  const parts = [];
  if (mask & 0x01) parts.push('Off');
  if (mask & 0x02) parts.push('Noise cancellation');
  if (mask & 0x04) parts.push('Transparency');
  return parts.length ? parts.join(' / ') : `Custom (0x${mask.toString(16)})`;
}

export function bytesToHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join(' ');
}

export function parseHexInput(hexString) {
  const cleaned = hexString.replace(/[^0-9a-fA-F]/g, '');
  if (!cleaned.length || cleaned.length % 2 !== 0) {
    throw new Error('Enter an even number of hex characters (e.g. AA 07 00 00 ...).');
  }
  const out = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Splits a raw byte chunk (which may contain multiple concatenated AA-framed packets)
 * into individual frames. Wire format: AA [LEN] 00 00 [CAT] [CMD] [SEQ] [PAYLEN_LO] [PAYLEN_HI] [PAYLOAD...]
 * Total frame length = LEN + 2.
 */
export function splitOpoFrames(bytes) {
  const frames = [];
  let i = 0;
  while (i + 2 <= bytes.length) {
    if (bytes[i] !== 0xaa) {
      i += 1;
      continue;
    }
    const frameLen = bytes[i + 1] + 2;
    if (frameLen < 6 || i + frameLen > bytes.length) {
      break;
    }
    frames.push(bytes.slice(i, i + frameLen));
    i += frameLen;
  }
  return frames;
}

/**
 * Exact parser verified against live OnePlus Nord Buds 2 (RFCOMM UUID 1107) captures:
 * - Battery reply:  AA 0F 00 00 06 81 [SEQ] 08 00 00 [CNT] (01 L) (02 R) [(03 CASE)]
 * - Battery event:  AA 0F 00 00 04 02 [SEQ] 08 00 01 [CNT] (01 L) (02 R) [(03 CASE)]
 * - Mode event:     AA 0B 00 00 04 02 [SEQ] 04 00 03 01 01 [MODE]
 * - ANC reply:      AA 08 00 00 04 84 [SEQ] 01 00 [STATUS] (00 = OK)
 */
export function parseOpoNotification(bytes) {
  if (!bytes || bytes.length < 9 || bytes[0] !== 0xaa) {
    return null;
  }

  const category = bytes[4];
  const subCommand = bytes[5];
  const payloadLen = bytes[7] | (bytes[8] << 8);
  const payload = bytes.slice(9, 9 + payloadLen);

  // Battery query reply (06 81, status=00) OR battery push event (04 02, event=01)
  const isBatteryReply = category === 0x06 && subCommand === 0x81 && payload.length >= 4 && payload[0] === 0x00;
  const isBatteryEvent = category === 0x04 && subCommand === 0x02 && payload.length >= 4 && payload[0] === 0x01;

  if (isBatteryReply || isBatteryEvent) {
    const count = payload[1];
    const result = { type: 'battery', left: null, right: null, case: null, raw: bytesToHex(bytes) };
    for (let k = 0; k < count; k += 1) {
      const idx = 2 + k * 2;
      if (idx + 1 >= payload.length) break;
      const id = payload[idx];
      const raw = payload[idx + 1];
      const entry =
        raw === 0x7f || raw === 0xff
          ? { percent: null, charging: false }
          : { charging: (raw & 0x80) !== 0, percent: Math.min(100, raw & 0x7f) };
      if (id === 0x01) result.left = entry;
      else if (id === 0x02) result.right = entry;
      else if (id === 0x03) result.case = entry;
    }
    if (result.left || result.right || result.case) {
      return result;
    }
  }

  // Push event 04 02, type 02 = live presence & lid state: (01 L) (02 R) (03 Case)
  // Verified 100% against physical OnePlus Nord Buds 2 (RFCOMM 1107) tests:
  //   Earbuds (0x01 L, 0x02 R):
  //     0x00 = Inside charging case (inCase: true)
  //     0x03 = Out of case / picked up (inCase: false)
  //   Case (0x03):
  //     0x04 = Lid open / active (reports case battery)
  //     0x00 = Lid closed
  if (category === 0x04 && subCommand === 0x02 && payload.length >= 4 && payload[0] === 0x02) {
    const count = payload[1];
    const presence = {};
    for (let k = 0; k < count; k += 1) {
      const idx = 2 + k * 2;
      if (idx + 1 >= payload.length) break;
      const id = payload[idx];
      const val = payload[idx + 1];
      if (id === 0x01) {
        presence.left = {
          raw: val,
          inCase: val === 0x00,
          charging: false,
          label: val === 0x00 ? 'In case' : val === 0x03 ? 'Out of case' : `State 0x${val.toString(16)}`,
        };
      } else if (id === 0x02) {
        presence.right = {
          raw: val,
          inCase: val === 0x00,
          charging: false,
          label: val === 0x00 ? 'In case' : val === 0x03 ? 'Out of case' : `State 0x${val.toString(16)}`,
        };
      } else if (id === 0x03) {
        presence.case = {
          raw: val,
          open: val === 0x04,
          charging: val === 0x01 || val === 0x02,
          label: val === 0x04 ? 'Lid open' : val === 0x01 || val === 0x02 ? 'Charging' : 'Lid closed',
        };
      }
    }
    return { type: 'presence', presence, raw: bytesToHex(bytes) };
  }

  // Push event 04 02, type 03 = ANC / wear event
  if (category === 0x04 && subCommand === 0x02 && payload.length >= 4 && payload[0] === 0x03 && payload[1] === 0x01) {
    const rawVal = payload[3];
    let mode = null;
    if (rawVal === ANC_MODE_BYTES.anc) mode = 'anc';
    else if (rawVal === ANC_MODE_BYTES.transparency) mode = 'transparency';
    else if (rawVal === ANC_MODE_BYTES.off) mode = 'off';
    return { type: 'anc', mode, rawVal, raw: bytesToHex(bytes) };
  }

  // Sound Master EQ active preset query reply: AA 09 00 00 0F 81 [SEQ] 02 00 00 [PRESET]
  if (category === 0x0f && subCommand === 0x81 && payload.length >= 2 && payload[0] === 0x00) {
    const rawVal = payload[1];
    return {
      type: 'eq',
      preset: EQ_BYTE_TO_PRESET[rawVal] || null,
      rawVal,
      raw: bytesToHex(bytes),
    };
  }

  // BassWave intensity reply: AA 0B 00 00 24 81 [SEQ] 04 00 00 FB 05 [SIGNED_INT8 -5..+5]
  if (category === 0x24 && subCommand === 0x81 && payload.length >= 4 && payload[0] === 0x00 && payload[1] === 0xfb) {
    const rawLevel = payload[3];
    const signedLevel = rawLevel > 127 ? rawLevel - 256 : rawLevel;
    return {
      type: 'basswave',
      max: payload[2],
      level: signedLevel,
      raw: bytesToHex(bytes),
    };
  }

  // Push event 04 02, type 05 = Game mode / low-latency live state (00=OFF, 01=ON)
  if (category === 0x04 && subCommand === 0x02 && payload.length >= 2 && payload[0] === 0x05) {
    return {
      type: 'gamemode',
      enabled: payload[1] === 0x01,
      raw: bytesToHex(bytes),
    };
  }

  // Custom 6-band EQ query reply (22 81):
  //   AA 28 00 00 22 81 [SEQ] 21 00 00 01 [active] FA 06 04 [nameLen] [name...] 06 (freqLE16, gainInt8) * 6
  if (category === 0x22 && subCommand === 0x81 && payload.length >= 12 && payload[0] === 0x00 && payload[3] === 0xfa) {
    const nameLen = payload[6];
    const nameStart = 7;
    const bandsStart = nameStart + nameLen;
    if (bandsStart + 1 <= payload.length) {
      const name = new TextDecoder().decode(payload.slice(nameStart, bandsStart));
      const bandCount = payload[bandsStart];
      const gains = [];
      for (let i = 0; i < bandCount; i += 1) {
        const bi = bandsStart + 1 + i * 3;
        if (bi + 2 >= payload.length) break;
        const rawG = payload[bi + 2];
        gains.push(rawG > 127 ? rawG - 256 : rawG);
      }
      if (gains.length === 6) {
        return {
          type: 'custom_eq',
          active: payload[2] === 0x01,
          name: name || 'Custom1',
          gains,
          raw: bytesToHex(bytes),
        };
      }
    }
  }

  // Feature flags query reply (0D 81): contains Game mode (0x06) and BassWave toggle (0x1D)
  if (category === 0x0d && subCommand === 0x81 && payload.length >= 4 && payload[0] === 0x00) {
    const count = payload[1];
    const flags = {};
    for (let k = 0; k < count; k += 1) {
      const idx = 2 + k * 2;
      if (idx + 1 >= payload.length) break;
      flags[payload[idx]] = payload[idx + 1];
    }
    if (0x1d in flags || 0x06 in flags) {
      return {
        type: 'feature_flags',
        bassWaveEnabled: 0x1d in flags ? flags[0x1d] === 0x01 : undefined,
        gameModeEnabled: 0x06 in flags ? flags[0x06] === 0x01 : undefined,
        flags,
        raw: bytesToHex(bytes),
      };
    }
  }

  // Touch gesture mapping reply (08 81):
  //   AA 31 00 00 08 81 [SEQ] 2A 00 00 [CNT] (side, 0x01, gesture, action) * CNT
  if (category === 0x08 && subCommand === 0x81 && payload.length >= 6 && payload[0] === 0x00) {
    const count = payload[1];
    const left = {};
    const right = {};
    for (let k = 0; k < count; k += 1) {
      const idx = 2 + k * 4;
      if (idx + 3 >= payload.length) break;
      const side = payload[idx];
      const gKey = GESTURE_BYTE_TO_KEY[payload[idx + 2]];
      const rawAction = payload[idx + 3];
      if (!gKey) continue;
      const label = GESTURE_ACTION_BYTE_TO_LABEL[rawAction] ?? `Action 0x${rawAction.toString(16)}`;
      if (side === 0x01) left[gKey] = label;
      else if (side === 0x02) right[gKey] = label;
    }
    return { type: 'gestures', left, right, raw: bytesToHex(bytes) };
  }

  // Touch-and-hold ANC cycle bitmask reply (0C 81):
  //   AA 0B 00 00 0C 81 [SEQ] 04 00 00 02 01 [MASK] (00=None, 07=ANC/Off/Transparency)
  if (category === 0x0c && subCommand === 0x81 && payload.length >= 4 && payload[0] === 0x00 && payload[1] === 0x02) {
    return { type: 'hold_cycle', mask: payload[3], raw: bytesToHex(bytes) };
  }

  // Command ACK replies (cmd | 0x80): AA 08 00 00 [CAT] [CMD|0x80] [SEQ] 01 00 [STATUS] (00 = OK)
  if ((subCommand & 0x80) !== 0 && payload.length >= 1 && !(category === 0x06 && subCommand === 0x81)) {
    return {
      type: 'ack',
      category,
      subCommand,
      ok: payload[0] === 0x00,
      status: payload[0],
      raw: bytesToHex(bytes),
    };
  }

  return {
    type: 'unknown',
    category,
    subCommand,
    payload: bytesToHex(payload),
    raw: bytesToHex(bytes),
  };
}
