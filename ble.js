import {
  OPO_SERVICE_UUID,
  OPO_WRITE_CHAR_UUID,
  OPO_NOTIFY_CHAR_UUID,
  STANDARD_BATTERY_SERVICE_UUID,
  STANDARD_BATTERY_LEVEL_UUID,
  OPTIONAL_SERVICES,
  HELLO_PACKET,
  REGISTER_PACKET,
  bytesToHex,
  parseOpoNotification,
} from './protocol.js';

export function detectEnvironment() {
  const ua = navigator.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isBluefy = /Bluefy/i.test(ua);
  const hasWebBluetooth = typeof navigator !== 'undefined' && 'bluetooth' in navigator && !!navigator.bluetooth;
  const isSecureContext = window.isSecureContext || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

  return {
    isIOS,
    isBluefy,
    hasWebBluetooth,
    isSecureContext,
    isStandalone,
  };
}

function formatErr(err) {
  if (!err) return 'Unknown error';
  if (typeof err === 'string') return err;
  const parts = [];
  if (err.name) parts.push(err.name);
  if (err.message) parts.push(err.message);
  if (err.code !== undefined && !parts.includes(String(err.code))) parts.push(`code=${err.code}`);
  if (parts.length) return parts.join(': ');
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

export class NordBudsBleClient {
  constructor({ onLog, onStateChange, onNotification, onServicesDiscovered, onStandardBattery }) {
    this.onLog = onLog;
    this.onStateChange = onStateChange;
    this.onNotification = onNotification;
    this.onServicesDiscovered = onServicesDiscovered;
    this.onStandardBattery = onStandardBattery;

    this.device = null;
    this.server = null;
    this.writeChar = null;
    this.notifyChar = null;
    this.connected = false;
    this.opoServiceFound = false;
    this.handshakeDone = false;

    this._handleDisconnect = this._handleDisconnect.bind(this);
    this._handleValueChanged = this._handleValueChanged.bind(this);
  }

  _log(dir, message) {
    this.onLog?.({ dir, message, time: new Date() });
  }

  _emitState() {
    this.onStateChange?.({
      connected: this.connected,
      deviceName: this.device?.name || null,
      opoServiceFound: this.opoServiceFound,
      handshakeDone: this.handshakeDone,
      hasWriteChar: !!this.writeChar,
      hasNotifyChar: !!this.notifyChar,
    });
  }

  _handleDisconnect() {
    this.connected = false;
    this.writeChar = null;
    this.notifyChar = null;
    this.opoServiceFound = false;
    this.handshakeDone = false;
    this._log('info', 'Bluetooth device disconnected.');
    this._emitState();
  }

  _handleValueChanged(event) {
    const view = event.target?.value;
    if (!view) return;
    const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    this._log('rx', bytesToHex(bytes));
    const parsed = parseOpoNotification(bytes);
    if (parsed) {
      this.onNotification?.(parsed, bytes);
    }
  }

  async _connectDevice(device) {
    if (this.device) {
      this.device.removeEventListener('gattserverdisconnected', this._handleDisconnect);
    }

    this.device = device;
    this.device.addEventListener('gattserverdisconnected', this._handleDisconnect);

    this._log('info', `Connecting GATT to "${device.name || 'Unnamed Device'}"...`);
    this.server = await device.gatt.connect();
    this.connected = true;
    this._emitState();

    // Wait briefly so Bluefy/Windows finishes pairing link negotiation before querying services
    await new Promise((resolve) => setTimeout(resolve, 350));
    if (!this.connected || !device.gatt.connected) {
      this._log('warn', 'Device dropped GATT link right after connect (common if buds only accept Classic Bluetooth/RFCOMM controls).');
      return device;
    }

    // Query targeted services FIRST (safer than wildcard getPrimaryServices() on Chrome/Bluefy)
    await this.tryBindOpoService();
    await this.tryReadStandardBattery();
    await this.discoverAllServices();
    this._emitState();
    return device;
  }

  async tryAutoReconnect() {
    if (!navigator.bluetooth || typeof navigator.bluetooth.getDevices !== 'function') {
      return false;
    }
    try {
      const devices = await navigator.bluetooth.getDevices();
      if (!devices.length) return false;
      const target =
        devices.find((d) => /oneplus|nord\s*buds/i.test(d.name || '')) ||
        devices[0];
      if (!target || !target.gatt) return false;
      this._log('info', `Found previously permitted device "${target.name || 'Earbuds'}", reconnecting...`);
      await this._connectDevice(target);
      return true;
    } catch (err) {
      this._log('info', `Auto-reconnect skipped: ${formatErr(err)}`);
      return false;
    }
  }

  async connect({ scanAll = true } = {}) {
    if (!navigator.bluetooth) {
      throw new Error('Web Bluetooth is not available in this browser. Open this page in Bluefy on iPhone (or Chrome on PC).');
    }

    const requestOptions = scanAll
      ? {
          acceptAllDevices: true,
          optionalServices: OPTIONAL_SERVICES,
        }
      : {
          filters: [{ services: [OPO_SERVICE_UUID] }, { namePrefix: 'OnePlus' }, { namePrefix: 'Nord' }],
          optionalServices: OPTIONAL_SERVICES,
        };

    this._log('info', 'Opening Bluetooth device picker...');
    const device = await navigator.bluetooth.requestDevice(requestOptions);
    await this._connectDevice(device);
  }

  async discoverAllServices() {
    if (!this.server || !this.connected) return [];
    const summary = [];

    try {
      const services = await this.server.getPrimaryServices();
      for (const service of services) {
        const entry = { uuid: service.uuid, characteristics: [] };
        try {
          const chars = await service.getCharacteristics();
          for (const ch of chars) {
            const props = [];
            if (ch.properties.read) props.push('read');
            if (ch.properties.write) props.push('write');
            if (ch.properties.writeWithoutResponse) props.push('writeWithoutResponse');
            if (ch.properties.notify) props.push('notify');
            if (ch.properties.indicate) props.push('indicate');
            entry.characteristics.push({ uuid: ch.uuid, props });
          }
        } catch (err) {
          entry.error = formatErr(err);
        }
        summary.push(entry);
      }
      this._log('info', `Discovered ${summary.length} primary GATT service(s).`);
    } catch (err) {
      this._log('warn', `Wildcard service discovery failed: ${formatErr(err)}`);
      // Fallback: individually probe each known optional service UUID
      for (const uuid of OPTIONAL_SERVICES) {
        if (!this.connected) break;
        try {
          const svc = await this.server.getPrimaryService(uuid);
          const entry = { uuid: svc.uuid, characteristics: [] };
          try {
            const chars = await svc.getCharacteristics();
            for (const ch of chars) {
              const props = [];
              if (ch.properties.read) props.push('read');
              if (ch.properties.write) props.push('write');
              if (ch.properties.writeWithoutResponse) props.push('writeWithoutResponse');
              if (ch.properties.notify) props.push('notify');
              if (ch.properties.indicate) props.push('indicate');
              entry.characteristics.push({ uuid: ch.uuid, props });
            }
          } catch (cErr) {
            entry.error = formatErr(cErr);
          }
          summary.push(entry);
        } catch {
          // Service not present on this device
        }
      }
      this._log('info', `Targeted UUID probe found ${summary.length} matching service(s).`);
    }

    this.onServicesDiscovered?.(summary);
    return summary;
  }

  async tryBindOpoService() {
    this.opoServiceFound = false;
    this.writeChar = null;
    this.notifyChar = null;

    if (!this.server) return false;

    try {
      const service = await this.server.getPrimaryService(OPO_SERVICE_UUID);
      this.opoServiceFound = true;
      this._log('info', 'Found OnePlus OPOv1 control service (079A).');

      try {
        this.notifyChar = await service.getCharacteristic(OPO_NOTIFY_CHAR_UUID);
      } catch {
        // Fallback: pick first notify-capable characteristic inside 079A
        const chars = await service.getCharacteristics();
        this.notifyChar = chars.find((c) => c.properties.notify || c.properties.indicate) || null;
        this.writeChar = chars.find((c) => c.properties.writeWithoutResponse || c.properties.write) || null;
      }

      if (!this.writeChar) {
        try {
          this.writeChar = await service.getCharacteristic(OPO_WRITE_CHAR_UUID);
        } catch {
          const chars = await service.getCharacteristics();
          this.writeChar = chars.find((c) => c.properties.writeWithoutResponse || c.properties.write) || null;
        }
      }

      // Attach listener BEFORE startNotifications() (important on Bluefy/iOS)
      if (this.notifyChar) {
        this.notifyChar.addEventListener('characteristicvaluechanged', this._handleValueChanged);
        await this.notifyChar.startNotifications();
        this._log('info', `Notifications enabled on ${this.notifyChar.uuid.slice(0, 8)}...`);
      }

      if (this.writeChar) {
        this._log('info', `Write channel ready on ${this.writeChar.uuid.slice(0, 8)}...`);
        await this.performHandshake();
      } else {
        this._log('warn', '079A service found, but no writable characteristic was discovered.');
      }

      return true;
    } catch (err) {
      this._log('warn', `OPOv1 service (079A) not exposed over BLE on this connection (${formatErr(err)}).`);
      return false;
    }
  }

  async tryReadStandardBattery() {
    if (!this.server) return null;
    try {
      const batteryService = await this.server.getPrimaryService(STANDARD_BATTERY_SERVICE_UUID);
      const batteryChar = await batteryService.getCharacteristic(STANDARD_BATTERY_LEVEL_UUID);
      const value = await batteryChar.readValue();
      const level = value.getUint8(0);
      this._log('info', `Standard BLE Battery Service (0x180F): ${level}%`);
      this.onStandardBattery?.(level);
      return level;
    } catch {
      return null;
    }
  }

  async writePacket(bytes, { preferWithResponse = false, label = '' } = {}) {
    if (!this.writeChar) {
      throw new Error('No writable OPOv1 characteristic connected. Check the BLE Lab tab.');
    }

    const canWithout = !!this.writeChar.properties.writeWithoutResponse;
    const canWith = !!this.writeChar.properties.write;
    const payload = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);

    if (preferWithResponse && canWith && typeof this.writeChar.writeValueWithResponse === 'function') {
      await this.writeChar.writeValueWithResponse(payload);
    } else if (canWithout && typeof this.writeChar.writeValueWithoutResponse === 'function') {
      await this.writeChar.writeValueWithoutResponse(payload);
    } else if (canWith && typeof this.writeChar.writeValueWithResponse === 'function') {
      await this.writeChar.writeValueWithResponse(payload);
    } else {
      await this.writeChar.writeValue(payload);
    }

    this._log('tx', `${label ? `[${label}] ` : ''}${bytesToHex(payload)}`);
  }

  async performHandshake() {
    await this.writePacket(HELLO_PACKET, { label: 'HELLO' });
    await new Promise((resolve) => setTimeout(resolve, 180));
    await this.writePacket(REGISTER_PACKET, { label: 'REGISTER' });
    this.handshakeDone = true;
    this._emitState();
    this._log('info', 'Handshake sent (HELLO + REGISTER).');
  }

  disconnect() {
    if (this.device?.gatt?.connected) {
      this.device.gatt.disconnect();
    } else {
      this._handleDisconnect();
    }
  }
}
