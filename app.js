import { NordBudsBleClient, detectEnvironment } from './ble.js';
import {
  OPO_SERVICE_UUID,
  HELLO_PACKET,
  REGISTER_PACKET,
  bytesToHex,
  buildAncModePacket,
  buildBassWavePacket,
  buildBassWaveQueryPacket,
  buildBassWaveTogglePacket,
  buildBassWaveToggleQueryPacket,
  buildBatteryQueryPacket,
  buildCustomEqPacket,
  buildCustomEqQueryPacket,
  buildEqPresetPacket,
  buildEqQueryPacket,
  buildGameModePacket,
  buildGestureQueryPacket,
  buildGestureSetPacket,
  buildHoldCycleQueryPacket,
  buildHoldCycleSetPacket,
  holdCycleMaskToLabel,
  parseHexInput,
  parseOpoNotification,
  splitOpoFrames,
} from './protocol.js';

const ANC_LABELS = { anc: 'Noise cancellation', off: 'Off', transparency: 'Transparency' };
const EQ_LABELS = { balanced: 'Balanced', bold: 'Bold', serenade: 'Clear Vocals', bass: 'Bass', custom: 'Custom1' };
const TAB_VIEWS = new Set(['device', 'controls']);

const DEFAULT_GESTURES = {
  left: {
    single: '—',
    double: '—',
    triple: '—',
    hold: '—',
    longHold: '—',
  },
  right: {
    single: '—',
    double: '—',
    triple: '—',
    hold: '—',
    longHold: '—',
  },
};

function emptyGestures() {
  return structuredClone(DEFAULT_GESTURES);
}

const state = {
  currentView: 'onboarding',
  demoMode: false,
  finish: 'white',
  activeSide: 'left',
  ancMode: null,
  eqPreset: 'bass',
  eqConfirmed: false,
  customEqName: 'Custom1',
  customEqGains: [0, 0, 0, 0, 0, 0],
  bassWaveEnabled: true,
  bassWave: 0,
  gameMode: false,
  gestures: emptyGestures(),
  holdCycleMask: null,
  gesturesSynced: false,
  battery: {
    left: null,
    right: null,
    case: null,
  },
  presence: {
    left: null,
    right: null,
    case: null,
  },
  lastRxTime: null,
  ble: {
    connected: false,
    deviceName: null,
    opoServiceFound: false,
    handshakeDone: false,
    hasWriteChar: false,
    hasNotifyChar: false,
  },
  bridge: {
    available: false,
    btRadioOn: null,
    scanning: false,
    hasScanned: false,
    manualDisconnected: false,
    connectingMac: null,
    scannedDevices: [],
    connected: false,
    reconnecting: false,
    deviceName: null,
    mac: null,
    uuid: null,
    channel: null,
    handshakeSent: false,
    lastLogId: 0,
    lanUrls: [],
    devices: [],
  },
  logs: [],
};

const els = {
  themeMeta: document.querySelector('meta[name="theme-color"]'),
  tabbar: document.getElementById('tabbar'),
  quickMenu: document.getElementById('quickMenu'),
  toast: document.getElementById('toast'),
  gameModeOverlay: document.getElementById('gameModeOverlay'),
  gameModeOffPill: document.getElementById('gameModeOffPill'),
  gtCanvas: document.getElementById('gtCanvas'),

  // Onboarding
  onboardAddBtn: document.getElementById('onboardAddBtn'),

  // Scan
  scanBackBtn: document.getElementById('scanBackBtn'),
  scanTitle: document.getElementById('scanTitle'),
  btRadioToggle: document.getElementById('btRadioToggle'),
  btRadioStatusText: document.getElementById('btRadioStatusText'),
  scanSpinnerRow: document.getElementById('scanSpinnerRow'),
  scanRadarSpinner: document.getElementById('scanRadarSpinner'),
  scanStatusText: document.getElementById('scanStatusText'),
  scanRescanBtn: document.getElementById('scanRescanBtn'),
  scanSubLabel: document.getElementById('scanSubLabel'),
  scanDeviceList: document.getElementById('scanDeviceList'),
  scanThumbImg: document.getElementById('scanThumbImg'),
  scanDeviceHint: document.getElementById('scanDeviceHint'),
  connectBtn: document.getElementById('connectBtn'),

  // Device
  menuFinishBtn: document.getElementById('menuFinishBtn'),
  deviceAddBtn: document.getElementById('deviceAddBtn'),
  moreMenuBtn: document.getElementById('moreMenuBtn'),
  deviceNameHeading: document.getElementById('deviceNameHeading'),
  batCaseVal: document.getElementById('batCaseVal'),
  batCaseBolt: document.getElementById('batCaseBolt'),
  batLeftVal: document.getElementById('batLeftVal'),
  batRightVal: document.getElementById('batRightVal'),
  openEqBtn: document.getElementById('openEqBtn'),
  eqStateLabel: document.getElementById('eqStateLabel'),
  gameModeToggle: document.getElementById('gameModeToggle'),

  // Env banner
  envBanner: document.getElementById('envBanner'),
  envBannerTitle: document.getElementById('envBannerTitle'),
  envBannerText: document.getElementById('envBannerText'),
  openInBluefyBtn: document.getElementById('openInBluefyBtn'),
  envDismissBtn: document.getElementById('envDismissBtn'),

  // EQ subpage
  eqBackBtn: document.getElementById('eqBackBtn'),
  bassWaveToggle: document.getElementById('bassWaveToggle'),
  bassWaveSlider: document.getElementById('bassWaveSlider'),
  bassWaveFill: document.getElementById('bassWaveFill'),
  bassWaveValue: document.getElementById('bassWaveValue'),
  dottedSliderWrap: document.querySelector('.dotted-slider-wrap'),
  addCustomEqBtn: document.getElementById('addCustomEqBtn'),
  addCustomEqLabel: document.getElementById('addCustomEqLabel'),
  openCustomEqRow: document.getElementById('openCustomEqRow'),
  customEqRowName: document.getElementById('customEqRowName'),
  customEqRowDivider: document.getElementById('customEqRowDivider'),
  customEqModal: document.getElementById('customEqModal'),
  eqModalCloseBtn: document.getElementById('eqModalCloseBtn'),
  eqModalTitle: document.getElementById('eqModalTitle'),
  eqModalTitleInput: document.getElementById('eqModalTitleInput'),
  eqModalEditBtn: document.getElementById('eqModalEditBtn'),
  eqModalResetBtn: document.getElementById('eqModalResetBtn'),
  eqGraphWrap: document.getElementById('eqGraphWrap'),
  eqGridLines: document.getElementById('eqGridLines'),
  eqAreaPath: document.getElementById('eqAreaPath'),
  eqLinePath: document.getElementById('eqLinePath'),
  eqNodesLayer: document.getElementById('eqNodesLayer'),
  saveCustomEqBtn: document.getElementById('saveCustomEqBtn'),

  // Earbud controls
  budVisual: document.getElementById('budVisual'),
  singleBudImg: document.getElementById('singleBudImg'),
  lblSingleTap: document.getElementById('lblSingleTap'),
  lblDoubleTap: document.getElementById('lblDoubleTap'),
  lblTripleTap: document.getElementById('lblTripleTap'),
  valSingleTap: document.getElementById('valSingleTap'),
  valDoubleTap: document.getElementById('valDoubleTap'),
  valTripleTap: document.getElementById('valTripleTap'),
  valHoldTap: document.getElementById('valHoldTap'),
  valLongHoldTap: document.getElementById('valLongHoldTap'),

  // About
  aboutRefreshBatBtn: document.getElementById('aboutRefreshBatBtn'),
  connPillText: document.getElementById('connPillText'),
  aboutColorBtn: document.getElementById('aboutColorBtn'),
  aboutColorLabel: document.getElementById('aboutColorLabel'),
  openSetupBtn: document.getElementById('openSetupBtn'),

  // Quick menu
  qmDisconnectBtn: document.getElementById('qmDisconnectBtn'),

  // Setup
  bluefySchemeUrl: document.getElementById('bluefySchemeUrl'),
  copySchemeBtn: document.getElementById('copySchemeBtn'),
  setupLaunchBluefy: document.getElementById('setupLaunchBluefy'),
  lanBridgeUrl: document.getElementById('lanBridgeUrl'),
  copyLanBtn: document.getElementById('copyLanBtn'),

  // Windows PC sidebar & live 3-slot status cards
  sbConnStatus: document.getElementById('sbConnStatus'),
  sbConnText: document.getElementById('sbConnText'),
  deviceConnBadge: document.getElementById('deviceConnBadge'),
  deviceConnBadgeText: document.getElementById('deviceConnBadgeText'),
  pcRefreshBatBtn: document.getElementById('pcRefreshBatBtn'),
  pcReconnectBtn: document.getElementById('pcReconnectBtn'),
  slotLeft: document.getElementById('slotLeft'),
  slotRight: document.getElementById('slotRight'),
  slotCase: document.getElementById('slotCase'),
  slotLeftPct: document.getElementById('slotLeftPct'),
  slotRightPct: document.getElementById('slotRightPct'),
  slotCasePct: document.getElementById('slotCasePct'),
  slotLeftSym: document.getElementById('slotLeftSym'),
  slotRightSym: document.getElementById('slotRightSym'),
  slotCaseSym: document.getElementById('slotCaseSym'),
  slotLeftBar: document.getElementById('slotLeftBar'),
  slotRightBar: document.getElementById('slotRightBar'),
  slotCaseBar: document.getElementById('slotCaseBar'),
  chargeLeftBadge: document.getElementById('chargeLeftBadge'),
  chargeRightBadge: document.getElementById('chargeRightBadge'),
  chargeCaseBadge: document.getElementById('chargeCaseBadge'),
  stateLeftPill: document.getElementById('stateLeftPill'),
  stateRightPill: document.getElementById('stateRightPill'),
  stateCasePill: document.getElementById('stateCasePill'),
  slotCaseOpenImg: document.getElementById('slotCaseOpenImg'),
};

const GAUGE_CIRC = 2 * Math.PI * 36;

let toastTimer = null;
function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2200);
}

function appendLog({ dir, message, time }) {
  const ts = (time || new Date()).toLocaleTimeString([], { hour12: false });
  const prefix = dir.toUpperCase().padEnd(4, ' ');
  const line = `[${ts}] ${prefix} ${message}`;
  state.logs.push(line);
  if (state.logs.length > 200) state.logs.shift();
}

function navigate(viewId) {
  state.currentView = viewId;
  els.quickMenu.classList.add('hidden');

  if (viewId !== 'onboarding' && viewId !== 'scan') {
    try {
      localStorage.setItem('nord_buds_2_onboarded', '1');
      localStorage.setItem('nord_buds_2_last_view', viewId);
    } catch {}
  }

  document.querySelectorAll('.view').forEach((v) => {
    v.classList.toggle('active', v.id === `view-${viewId}`);
  });

  const isOnboarding = viewId === 'onboarding';
  document.body.classList.toggle('theme-onboarding', isOnboarding);
  if (els.themeMeta) {
    els.themeMeta.setAttribute('content', isOnboarding ? '#0b2236' : '#f3f4f6');
  }

  const showTabs = TAB_VIEWS.has(viewId);
  els.tabbar.classList.toggle('hidden', !showTabs);
  if (showTabs) {
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === viewId);
    });
  }

  document.querySelectorAll('.sb-nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.nav === viewId);
  });

  if (viewId === 'controls' && (state.bridge.connected || state.ble.hasWriteChar)) {
    syncGesturesFromBuds();
  }

  window.scrollTo({ top: 0 });
}

const CASE_STATE_IMAGES = {
  closed: './assets/nord-buds-2-case-white-closed.png',
  both: './assets/nord-buds-2-case-white-open.png',
  leftOnly: './assets/nord-buds-2-case-white-left-only.png',
  rightOnly: './assets/nord-buds-2-case-white-right-only.png',
  empty: './assets/nord-buds-2-case-white-empty.png',
};

// Preload all open/closed case states for instant, flicker-free bud removal/insert transitions
Object.values(CASE_STATE_IMAGES).forEach((src) => {
  const img = new Image();
  img.src = src;
});

function getCaseStateVisual() {
  const rfcommLive = state.bridge.connected || state.ble.connected;
  const isDemo = state.demoMode && !rfcommLive;
  if (!rfcommLive && !isDemo) {
    return { isOpen: false, openSrc: CASE_STATE_IMAGES.both, heroSrc: CASE_STATE_IMAGES.closed };
  }

  const pr = state.presence;
  const leftKnown = pr.left != null;
  const rightKnown = pr.right != null;
  const leftIn = leftKnown ? !!pr.left.inCase : true;
  const rightIn = rightKnown ? !!pr.right.inCase : true;
  const bothOut = leftKnown && rightKnown && !leftIn && !rightIn;
  const explicitClosed = pr.case?.open === false;
  const isOpen = explicitClosed ? false : (!!pr.case?.open || bothOut);

  let openSrc = CASE_STATE_IMAGES.both;
  if (leftIn && !rightIn) openSrc = CASE_STATE_IMAGES.leftOnly;
  else if (!leftIn && rightIn) openSrc = CASE_STATE_IMAGES.rightOnly;
  else if (!leftIn && !rightIn) openSrc = CASE_STATE_IMAGES.empty;

  return {
    isOpen,
    openSrc,
    heroSrc: isOpen ? openSrc : CASE_STATE_IMAGES.closed,
  };
}

function applyHeroCasePhoto() {
  const visual = getCaseStateVisual();

  if (els.slotCaseOpenImg && els.slotCaseOpenImg.getAttribute('src') !== visual.openSrc) {
    els.slotCaseOpenImg.setAttribute('src', visual.openSrc);
  }
  if (els.slotCase) {
    els.slotCase.classList.toggle('lid-open', visual.isOpen);
  }
}

function updateCasePhotoLeds(isConnected) {
  document.querySelectorAll('.case-photo-led').forEach((led) => {
    led.classList.toggle('led-green', isConnected);
    led.classList.toggle('led-orange', !isConnected);
  });
}

function applyFinish(finish) {
  state.finish = finish === 'gray' ? 'gray' : 'white';
  const caseSrc = `./assets/nord-buds-2-case-${state.finish}.jpg`;
  const budSrc = `./assets/nord-buds-2-bud-${state.finish}.jpg`;
  applyHeroCasePhoto();
  els.singleBudImg.setAttribute('src', budSrc);
  els.scanThumbImg.setAttribute('src', caseSrc);
  if (els.aboutColorLabel) {
    els.aboutColorLabel.textContent = state.finish === 'gray' ? 'Thunder Gray' : 'Lightning White';
  }
}

function enableDemoMode(navigateHome = true) {
  if (state.ble.connected) {
    showToast('Disconnect real earbuds to use Demo mode.');
    return;
  }
  state.demoMode = true;
  state.battery = {
    case: { percent: 40, charging: true },
    left: { percent: 100, charging: false },
    right: { percent: 98, charging: true },
  };
  state.presence = {
    left: { inCase: false, charging: false, label: 'Out of case' },
    right: { inCase: true, charging: true, label: 'In case' },
    case: { open: true, charging: true, label: 'Charging' },
  };
  renderUI();
  if (navigateHome) navigate('device');
}

function renderBattery() {
  const { left, right, case: kase } = state.battery;
  const pr = state.presence;
  const rfcommLive = state.bridge.connected || state.ble.connected;
  const isDemo = state.demoMode && !rfcommLive;

  // Compact inline header strip (mobile)
  els.batLeftVal.textContent = (rfcommLive || isDemo) && left?.percent != null ? `${left.percent}` : '—';
  els.batRightVal.textContent = (rfcommLive || isDemo) && right?.percent != null ? `${right.percent}` : '—';
  els.batCaseVal.textContent = (rfcommLive || isDemo) && kase?.percent != null ? `${kase.percent}` : '—';
  els.batCaseBolt.classList.toggle('hidden', !((rfcommLive || isDemo) && (kase?.charging || pr.case?.charging)));

  // Rich 3-slot live status cards — NEVER display stale/cached data as live
  const paintSlot = (slotEl, pctEl, symEl, barEl, chargeEl, pillEl, bat, info, isCase) => {
    if (!slotEl) return;
    const pct = (rfcommLive || isDemo) && bat?.percent != null ? Math.max(0, Math.min(100, bat.percent)) : null;
    const charging =
      (rfcommLive || isDemo) &&
      !!(bat?.charging || info?.charging || (!isCase && info?.inCase && pct !== null && pct < 100));

    pctEl.textContent = pct !== null ? `${pct}` : '—';
    symEl.textContent = pct !== null ? '%' : '';

    // Keep real earbud & case photos 100% unclipped; animate the minimal hairline battery bar below %
    if (barEl) {
      barEl.style.width = `${pct !== null ? pct : 0}%`;
      barEl.classList.toggle('is-low', pct !== null && pct <= 20 && !charging);
    }

    chargeEl.classList.toggle('hidden', !charging);

    slotEl.classList.toggle('charging', charging);
    slotEl.classList.toggle('in-case', !isCase && (rfcommLive || isDemo) && !!info?.inCase);

    // No "In case" / "Out of case" / "Lid open" / "Lid closed" text pills —
    // the open-case photo visually shows which bud(s) are inside or removed.
    if (pillEl) {
      pillEl.className = 'presence-pill hidden';
      pillEl.textContent = '';
    }
  };

  paintSlot(els.slotLeft, els.slotLeftPct, els.slotLeftSym, els.slotLeftBar, els.chargeLeftBadge, els.stateLeftPill, left, pr.left, false);
  paintSlot(els.slotRight, els.slotRightPct, els.slotRightSym, els.slotRightBar, els.chargeRightBadge, els.stateRightPill, right, pr.right, false);
  paintSlot(els.slotCase, els.slotCasePct, els.slotCaseSym, els.slotCaseBar, els.chargeCaseBadge, els.stateCasePill, kase, pr.case, true);

  updateCasePhotoLeds(rfcommLive || isDemo);
  applyHeroCasePhoto();
}

function getDisplayedHoldLabel(rawHold) {
  if (rawHold === 'Noise control') {
    if (state.holdCycleMask === 0x00) return 'None';
    if (state.holdCycleMask !== null) return holdCycleMaskToLabel(state.holdCycleMask);
  }
  return rawHold;
}

function renderGestures() {
  const side = state.activeSide;
  const word = side === 'left' ? 'left' : 'right';
  const g = state.gestures[side];
  const holdText = getDisplayedHoldLabel(g.hold);

  els.budVisual.classList.toggle('left', side === 'left');
  els.budVisual.classList.toggle('right', side === 'right');
  document.querySelectorAll('.lr-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.side === side);
  });

  els.lblSingleTap.textContent = `Single-tap ${word} earbud`;
  els.lblDoubleTap.textContent = `Double-tap ${word} earbud`;
  els.lblTripleTap.textContent = `Triple-tap ${word} earbud`;

  els.valSingleTap.textContent = g.single;
  els.valDoubleTap.textContent = g.double;
  els.valTripleTap.textContent = g.triple;
  els.valHoldTap.textContent = holdText;
  els.valLongHoldTap.textContent = g.longHold;
}

function renderServices() {}

function renderBassWave() {
  const lvl = Math.max(-5, Math.min(5, Math.round(state.bassWave)));
  els.bassWaveToggle.checked = state.bassWaveEnabled;
  if (els.bassWaveSlider) els.bassWaveSlider.value = String(lvl);
  if (els.bassWaveValue) els.bassWaveValue.textContent = lvl > 0 ? `+${lvl}` : String(lvl);
  if (els.bassWaveFill) els.bassWaveFill.style.width = `${((lvl + 5) / 10) * 100}%`;
  if (els.dottedSliderWrap) els.dottedSliderWrap.classList.toggle('disabled', !state.bassWaveEnabled);
}

function renderUI() {
  const { connected: bleConn, deviceName: bleName, opoServiceFound, handshakeDone, hasWriteChar } = state.ble;
  const br = state.bridge;
  const connected = br.connected || bleConn;
  const canSend = br.connected || hasWriteChar;
  const activeMode = false;

  // Hide Quick Actions Reconnect button when earbuds are already connected
  if (els.pcReconnectBtn) els.pcReconnectBtn.classList.toggle('hidden', connected);

  if (br.connected) {
    els.deviceNameHeading.textContent = br.deviceName || 'OnePlus Nord Buds 2';
    if (els.connPillText) els.connPillText.textContent = `Connected · RFCOMM${br.channel ? ` CH ${br.channel}` : ''}`;
    els.scanTitle.textContent = 'Connected';
    els.scanSubLabel.textContent = 'Earbuds connected and ready';
    els.scanDeviceHint.textContent = `● Connected · ${br.mac || 'RFCOMM'}`;
    els.scanDeviceHint.classList.add('is-connected');
    els.connectBtn.textContent = 'Open';
    els.connectBtn.classList.add('is-connected');
  } else if (bleConn) {
    els.deviceNameHeading.textContent = bleName || 'OnePlus Nord Buds 2';
    if (els.connPillText) els.connPillText.textContent = opoServiceFound ? 'Connected · OPOv1' : 'Connected (Limited)';
    els.scanTitle.textContent = 'Connected';
    els.scanSubLabel.textContent = 'Earbuds connected';
    els.scanDeviceHint.textContent = '● Connected · Web Bluetooth';
    els.scanDeviceHint.classList.add('is-connected');
    els.connectBtn.textContent = 'Open';
    els.connectBtn.classList.add('is-connected');
  } else if (activeMode) {
    els.deviceNameHeading.textContent = 'OnePlus Nord Buds 2';
    if (els.connPillText) els.connPillText.textContent = 'Demo Mode';
    els.scanTitle.textContent = 'Connect Bluetooth';
    els.scanSubLabel.textContent = 'Select a device to connect';
    els.scanDeviceHint.textContent = 'Bluetooth · Auto-enable & connect';
    els.scanDeviceHint.classList.remove('is-connected');
    els.connectBtn.textContent = 'Connect';
    els.connectBtn.classList.remove('is-connected');
  } else if (br.available) {
    const buds = br.devices.find((d) => isOnePlusBudsName(d.name));
    const winConnected = !!buds?.connected && !br.manualDisconnected;
    els.deviceNameHeading.textContent = 'OnePlus Nord Buds 2';
    if (els.connPillText) els.connPillText.textContent = winConnected ? 'Connecting…' : br.btRadioOn === false ? 'Bluetooth Off' : 'Disconnected';
    els.scanTitle.textContent = winConnected ? 'Connecting…' : br.scanning ? 'Scanning…' : 'Connect Bluetooth';
    els.scanSubLabel.textContent = winConnected ? 'Waiting for buds' : 'Your OnePlus Buds';
    els.scanDeviceHint.textContent = buds
      ? (winConnected ? 'Connecting…' : `Paired · ${buds.mac}`)
      : br.btRadioOn === false
        ? 'Bluetooth is off — tap Scan or Connect'
        : 'Ready to scan & connect';
    els.scanDeviceHint.classList.remove('is-connected');
    els.connectBtn.textContent = 'Connect';
    els.connectBtn.classList.remove('is-connected');
  } else {
    els.deviceNameHeading.textContent = 'OnePlus Nord Buds 2';
    if (els.connPillText) els.connPillText.textContent = 'Disconnected';
    els.scanTitle.textContent = 'Connect Bluetooth';
    els.scanSubLabel.textContent = 'Select a device to connect';
    els.scanDeviceHint.textContent = 'Web Bluetooth · OPOv1';
    els.scanDeviceHint.classList.remove('is-connected');
    els.connectBtn.textContent = 'Connect';
    els.connectBtn.classList.remove('is-connected');
  }

  // Sync Bluetooth radio switch
  if (els.btRadioToggle) {
    els.btRadioToggle.disabled = !br.available;
    els.btRadioToggle.checked = !!(br.available && br.btRadioOn);
  }
  if (els.scanRadarSpinner && els.scanStatusText && els.scanRescanBtn) {
    const foundBuds = (br.hasScanned ? br.scannedDevices : br.devices).filter((d) => isOnePlusBudsName(d.name));
    els.scanRadarSpinner.classList.toggle('hidden', !br.scanning);
    els.scanRescanBtn.disabled = !!br.scanning || !br.available;
    els.scanRescanBtn.textContent = br.scanning ? 'Scanning...' : 'Scan';
    if (br.scanning) {
      els.scanStatusText.textContent = 'Searching for OnePlus Buds...';
    } else if (br.connected) {
      els.scanStatusText.textContent = `Connected to ${br.deviceName || 'OnePlus Nord Buds 2'}`;
    } else if (br.btRadioOn === false) {
      els.scanStatusText.textContent = 'Tap Scan to auto-enable Bluetooth';
    } else if (foundBuds.length > 0) {
      els.scanStatusText.textContent = `Found ${foundBuds.length} OnePlus Buds device${foundBuds.length === 1 ? '' : 's'}`;
    } else if (br.hasScanned) {
      els.scanStatusText.textContent = 'No buds found';
    } else {
      els.scanStatusText.textContent = 'Tap Scan to find your OnePlus Buds';
    }
  }
  renderScanDevices();

  // Sync Windows PC sidebar connection badge & case LED color (Green = connected, Orange = disconnected)
  const bothInCase = !!(state.presence.left?.inCase && state.presence.right?.inCase);
  if (els.sbConnStatus && els.sbConnText) {
    let cls = 'offline';
    let label = 'Disconnected';
    if (br.connected || bleConn) {
      cls = 'online';
      label = 'Connected';
    } else if (br.available) {
      const buds = br.devices.find((d) => isOnePlusBudsName(d.name));
      if (buds?.connected && !br.manualDisconnected) {
        cls = 'demo';
        label = 'Connecting…';
      }
    }
    els.sbConnStatus.className = `sb-conn-pill ${cls}`;
    els.sbConnText.textContent = label;
    if (els.deviceConnBadge && els.deviceConnBadgeText) {
      els.deviceConnBadge.className = `conn-badge ${cls}`;
      els.deviceConnBadgeText.textContent = label;
    }
  }

  if (els.lanBridgeUrl) {
    const lan = br.lanUrls?.[0] || location.origin;
    els.lanBridgeUrl.textContent = lan;
  }

  document.querySelectorAll('.noise-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.anc === state.ancMode);
  });

  document.querySelectorAll('.eq-radio-row').forEach((row) => {
    row.classList.toggle('active', row.dataset.eq === state.eqPreset);
  });
  els.eqStateLabel.textContent = state.eqConfirmed ? (EQ_LABELS[state.eqPreset] || 'Balanced') : 'Untested';

  els.gameModeToggle.checked = state.gameMode;
  applyFinish(state.finish);
  renderBassWave();
  renderBattery();
  renderGestures();
}

const ble = new NordBudsBleClient({
  onLog: appendLog,
  onStateChange: (next) => {
    state.ble = next;
    if (next.connected && state.demoMode) {
      state.demoMode = false;
    }
    renderUI();
  },
  onServicesDiscovered: renderServices,
  onStandardBattery: (level) => {
    if (!state.battery.left) {
      state.battery.left = { percent: level, charging: false };
      renderBattery();
    }
  },
  onNotification: (parsed) => {
    if (parsed.type === 'battery') {
      state.battery = {
        left: parsed.left ?? state.battery.left,
        right: parsed.right ?? state.battery.right,
        case: parsed.case ?? state.battery.case,
      };
      renderBattery();
      showToast('Battery updated');
    } else if (parsed.type === 'anc' && parsed.mode) {
      state.ancMode = parsed.mode;
      renderUI();
    }
  },
});

async function bridgeSendBytes(bytes, label = '') {
  const hex = bytesToHex(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  const res = await fetch('/api/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hex, label }),
  });
  return res.ok;
}

async function bridgePerformHandshake() {
  await bridgeSendBytes(HELLO_PACKET, 'HELLO');
  await new Promise((r) => setTimeout(r, 180));
  await bridgeSendBytes(REGISTER_PACKET, 'REGISTER');
  state.bridge.handshakeSent = true;
  renderUI();
  await new Promise((r) => setTimeout(r, 180));
  await bridgeSendBytes(buildBatteryQueryPacket(), 'BAT_QUERY');
}

async function sendControlPacket(packet, label) {
  if (state.bridge.connected) {
    try {
      const ok = await bridgeSendBytes(packet, label);
      if (!ok) showToast(`Bridge send failed (${label})`);
      return ok;
    } catch (err) {
      appendLog({ dir: 'warn', message: `Bridge ${label} error: ${err.message}` });
      showToast(err.message);
      return false;
    }
  }

  // If running with Windows bridge and buds are connected in Windows, auto-try RFCOMM connect once
  if (state.bridge.available && !state.demoMode) {
    showToast('Reconnecting RFCOMM...');
    try {
      const res = await fetch('/api/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (data?.status) applyBridgeStatus(data.status);
      if (data?.ok) {
        return await bridgeSendBytes(packet, label);
      }
      showToast('Open the case lid or disconnect HeyMelody on phone');
      return false;
    } catch {
      showToast('Bridge unreachable');
      return false;
    }
  }

  if (state.ble.hasWriteChar) {
    try {
      await ble.writePacket(packet, { label });
      return true;
    } catch (err) {
      appendLog({ dir: 'warn', message: `${label} failed: ${err.message}` });
      showToast(err.message);
      return false;
    }
  }

  if (state.demoMode) {
    appendLog({ dir: 'info', message: `[DEMO] ${label} applied locally.` });
    return true;
  }

  showToast('Connect earbuds or tap Demo first.');
  return false;
}

function initEnvironment() {
  const env = detectEnvironment();
  const pageUrl = location.href.split('#')[0];
  const bluefyUrl = `bluefy://open?url=${pageUrl}`;

  if (els.openInBluefyBtn) els.openInBluefyBtn.href = bluefyUrl;
  if (els.setupLaunchBluefy) els.setupLaunchBluefy.href = bluefyUrl;
  if (els.bluefySchemeUrl) els.bluefySchemeUrl.textContent = bluefyUrl;

  if (!env.hasWebBluetooth) {
    els.envBanner.classList.remove('hidden');
    if (env.isIOS && !env.isBluefy) {
      els.envBannerTitle.textContent = 'Open in Bluefy for Bluetooth';
      els.envBannerText.textContent =
        'iPhone Safari and iOS Chrome block Web Bluetooth. Install Bluefy (free on the App Store), then tap below to connect.';
    } else if (!env.isSecureContext) {
      els.envBannerTitle.textContent = 'HTTPS required for Bluetooth';
      els.envBannerText.textContent = 'Serve this app over https:// or localhost to unlock Web Bluetooth.';
      els.openInBluefyBtn.classList.add('hidden');
    } else {
      els.envBannerTitle.textContent = 'Web Bluetooth unavailable';
      els.envBannerText.textContent = 'Use Chrome/Edge on Windows or Android, or Bluefy on iPhone to connect.';
    }
  }

  if ('serviceWorker' in navigator && env.isSecureContext) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

// Navigation wiring
document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => navigate(btn.dataset.tab));
});

document.querySelectorAll('[data-back]').forEach((btn) => {
  btn.addEventListener('click', () => navigate(btn.dataset.back));
});

els.onboardAddBtn.addEventListener('click', () => {
  navigate('scan');
  if (state.bridge.available) runBluetoothScan();
});

els.scanBackBtn.addEventListener('click', () => navigate(state.ble.connected || state.bridge.connected ? 'device' : 'onboarding'));

els.deviceAddBtn.addEventListener('click', () => {
  navigate('scan');
  if (state.bridge.available) runBluetoothScan();
});
async function syncEqStateFromBuds() {
  if (!state.bridge.connected && !state.ble.hasWriteChar) return;
  try {
    await sendControlPacket(buildEqQueryPacket(), 'EQ_QUERY');
    await new Promise((r) => setTimeout(r, 90));
    await sendControlPacket(buildBassWaveToggleQueryPacket(), 'BW_TOGGLE_QUERY');
    await new Promise((r) => setTimeout(r, 90));
    await sendControlPacket(buildBassWaveQueryPacket(), 'BW_LEVEL_QUERY');
    await new Promise((r) => setTimeout(r, 90));
    await sendControlPacket(buildCustomEqQueryPacket(), 'CUSTOM_EQ_QUERY');
  } catch {}
}

async function syncGesturesFromBuds() {
  if (!state.bridge.connected && !state.ble.hasWriteChar) return;
  try {
    await sendControlPacket(buildGestureQueryPacket(), 'GESTURE_QUERY');
    await new Promise((r) => setTimeout(r, 90));
    await sendControlPacket(buildHoldCycleQueryPacket(), 'HOLD_CYCLE_QUERY');
  } catch {}
}

els.openEqBtn.addEventListener('click', () => {
  navigate('eq');
  syncEqStateFromBuds();
});
els.eqBackBtn.addEventListener('click', () => navigate('device'));
els.openSetupBtn?.addEventListener('click', () => navigate('device'));

els.envDismissBtn.addEventListener('click', () => els.envBanner.classList.add('hidden'));

// Top-right quick menu on Device screen
els.moreMenuBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  els.quickMenu.classList.toggle('hidden');
});

document.addEventListener('click', (e) => {
  if (!els.quickMenu.classList.contains('hidden') && !els.quickMenu.contains(e.target) && e.target !== els.moreMenuBtn) {
    els.quickMenu.classList.add('hidden');
  }
});

// Windows PC sidebar & quick action buttons
document.querySelectorAll('.sb-nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => navigate(btn.dataset.nav));
});

els.pcReconnectBtn?.addEventListener('click', () => startConnect(true, null, true));
async function refreshBatteryAction() {
  await sendControlPacket(buildBatteryQueryPacket(), 'BAT_QUERY');
}

els.pcRefreshBatBtn?.addEventListener('click', refreshBatteryAction);
els.menuFinishBtn.addEventListener('click', () => navigate('features'));
els.qmDisconnectBtn.addEventListener('click', () => {
  if (state.bridge.connected) fetch('/api/disconnect', { method: 'POST' }).catch(() => {});
  if (state.ble.connected) ble.disconnect();
  state.demoMode = false;
  state.bridge.handshakeSent = false;
  state.battery = { left: null, right: null, case: null };
  state.presence = { left: null, right: null, case: null };
  renderUI();
  navigate('onboarding');
});

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isOnePlusBudsName(name) {
  const n = String(name || '');
  return (/oneplus/i.test(n) && /buds/i.test(n)) || /nord\s*buds/i.test(n);
}

let lastScanRenderKey = '';
function renderScanDevices() {
  if (!els.scanDeviceList) return;
  const br = state.bridge;
  if (!br.available) return;

  const rawList = br.hasScanned ? br.scannedDevices : br.devices;
  const list = rawList.filter((d) => isOnePlusBudsName(d.name));

    const key = JSON.stringify({
    finish: state.finish,
    scanning: !!br.scanning,
    hasScanned: !!br.hasScanned,
    manualDisconnected: !!br.manualDisconnected,
    connMac: br.connected ? br.mac : null,
    connectingMac: br.connectingMac,
    list: list.map((d) => [d.mac, d.name, !!d.connected, !!d.paired]),
  });
  if (key === lastScanRenderKey) return;
  lastScanRenderKey = key;

  if (els.scanSubLabel) {
    const showHeader = !br.scanning && list.length > 0;
    els.scanSubLabel.textContent = showHeader ? 'Connected' : '';
    els.scanSubLabel.classList.toggle('hidden', !showHeader);
  }

  // State 1: Big centered radio radar scan animation (everything else disappears!)
  if (br.scanning) {
    els.scanDeviceList.innerHTML = `
      <div class="bt-stage bt-scanning-stage" role="status" aria-live="polite">
        <div class="bt-radar">
          <span class="bt-radar-ring r1"></span>
          <span class="bt-radar-ring r2"></span>
          <span class="bt-radar-ring r3"></span>
          <span class="bt-radar-sweep"></span>
          <span class="bt-radar-core" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="6.5 6.5 17.5 17.5 12 23 12 1 17.5 6.5 6.5 17.5" />
            </svg>
          </span>
        </div>
        <p class="bt-scan-label">Scanning for OnePlus Buds…</p>
      </div>`;
    return;
  }

  // State 2: Not found — radar disappears, transparent case open/close animation + subtle notes + Rescan
  if (list.length === 0) {
    els.scanDeviceList.innerHTML = `
      <div class="bt-stage bt-notfound-stage">
        <div class="bt-case-anim" aria-hidden="true">
          <img class="bt-case-img bt-case-closed" src="./assets/nord-buds-2-case-white-closed.png" alt="" />
          <img class="bt-case-img bt-case-open" src="./assets/nord-buds-2-case-white-open.png" alt="" />
        </div>
        <p class="bt-open-text">Open the case lid to connect</p>
        <button id="emptyRescanBtn" class="btn-pill btn-blue bt-rescan-btn" type="button">Rescan</button>
        <p class="bt-reset-whisper">First time pairing? Press and hold the reset button on the back of the case for 2s.</p>
      </div>`;
    document.getElementById('emptyRescanBtn')?.addEventListener('click', () => runBluetoothScan());
    return;
  }

  const caseImg = './assets/nord-buds-2-case-white-closed.png';
  els.scanDeviceList.innerHTML = list
    .map((d) => {
      const isActive = br.connected && br.mac && d.mac && br.mac.toUpperCase() === d.mac.toUpperCase();
      const isConnectingThis = !!(br.connectingMac && d.mac && br.connectingMac.toUpperCase() === d.mac.toUpperCase());
      const isWinWait = !isActive && !!d.connected && !br.manualDisconnected;
      const status = isConnectingThis || isWinWait
        ? 'Connecting…'
        : isActive
          ? '● Connected'
          : d.paired
            ? 'Paired'
            : 'Ready to pair';
      const btnText = isConnectingThis
        ? 'Connecting…'
        : isActive
          ? 'Disconnect'
          : d.paired
            ? 'Connect'
            : 'Pair & Connect';
      const hintText = isActive ? status : `${status} · ${d.mac}`;
      return `
        <div class="hm-card scan-device-card is-target">
          <img class="scan-thumb" src="${caseImg}" alt="${escapeHtml(d.name)}" />
          <div class="scan-device-info">
            <span class="scan-device-name">${escapeHtml(d.name || 'OnePlus Nord Buds 2')}</span>
            <span class="scan-device-hint ${isActive ? 'is-connected' : ''}">${escapeHtml(hintText)}</span>
          </div>
          <button class="scan-connect-btn ${isActive ? 'is-disconnect' : ''}" type="button" data-action="${isActive ? 'disconnect' : 'connect'}" data-connect-mac="${escapeHtml(d.mac)}" ${isConnectingThis ? 'disabled' : ''}>${btnText}</button>
        </div>`;
    })
    .join('');

  els.scanDeviceList.querySelectorAll('[data-connect-mac]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (btn.dataset.action === 'disconnect') {
        btn.disabled = true;
        btn.textContent = 'Disconnecting...';
        try {
          await fetch('/api/disconnect', { method: 'POST' });
        } catch {}
        state.bridge.connected = false;
        state.bridge.manualDisconnected = true;
        state.bridge.handshakeSent = false;
        state.battery = { left: null, right: null, case: null };
        state.presence = { left: null, right: null, case: null };
        state.ancMode = null;
        showToast('Disconnected');
        renderUI();
        return;
      }
      state.bridge.manualDisconnected = false;
      startConnect(true, btn.dataset.connectMac || null, false, btn);
    });
  });
}

async function togglePcBluetooth(turnOn) {
  if (!state.bridge.available) return;
  if (els.btRadioToggle) els.btRadioToggle.disabled = true;
  if (els.btRadioStatusText) els.btRadioStatusText.textContent = turnOn ? 'Turning Bluetooth on...' : 'Turning Bluetooth off...';
  try {
    const res = await fetch('/api/bluetooth/power', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ on: !!turnOn }),
    });
    const data = await res.json();
    state.bridge.btRadioOn = !!data.btRadioOn;
    if (data.ok) {
      showToast(data.btRadioOn ? 'PC Bluetooth turned ON' : 'PC Bluetooth turned OFF');
      if (data.btRadioOn && state.currentView === 'scan') {
        runBluetoothScan();
      }
    } else {
      showToast('Could not toggle PC Bluetooth');
    }
  } catch {
    showToast('Bridge unreachable');
  } finally {
    renderUI();
  }
}

async function runBluetoothScan() {
  if (!state.bridge.available || state.bridge.scanning) return;
  state.bridge.scanning = true;
  renderUI();
  try {
    const res = await fetch('/api/scan', { method: 'POST' });
    const data = await res.json();
    if (typeof data.btRadioOn === 'boolean') state.bridge.btRadioOn = data.btRadioOn;
    if (data.turnedOn) showToast('PC Bluetooth turned ON automatically');
    if (Array.isArray(data.devices)) state.bridge.scannedDevices = data.devices.filter((d) => isOnePlusBudsName(d.name));
    state.bridge.hasScanned = true;
    if (!data.ok) showToast(data.error || 'Bluetooth scan failed');
  } catch {
    showToast('Bridge unreachable');
  } finally {
    state.bridge.scanning = false;
    renderUI();
  }
}

els.btRadioToggle?.addEventListener('change', (e) => togglePcBluetooth(e.target.checked));
els.scanRescanBtn?.addEventListener('click', () => runBluetoothScan());

// Connect / Scan flow (auto-enables PC Bluetooth, wakes device & opens RFCOMM — zero manual Settings!)
async function startConnect(scanAll = true, mac = null, openScanOnFail = false, clickedBtn = null) {
  // If already connected to requested device (or any when no specific mac), open Device screen
  if (scanAll && !mac && (state.bridge.connected || state.ble.connected)) {
    navigate('device');
    return;
  }
  if (mac && state.bridge.connected && state.bridge.mac && state.bridge.mac.toUpperCase() === mac.toUpperCase()) {
    navigate('device');
    return;
  }

  const targetBtn = clickedBtn || els.connectBtn;
  state.bridge.connectingMac = mac || (state.bridge.devices.find((d) => /oneplus|nord/i.test(d.name || ''))?.mac ?? '__auto__');
  renderUI();
  els.scanTitle.textContent = 'Connecting...';
  els.scanSubLabel.textContent = state.bridge.btRadioOn === false ? 'Turning on PC Bluetooth & connecting...' : 'Connecting...';
  if (targetBtn) {
    targetBtn.textContent = 'Connecting...';
    targetBtn.disabled = true;
  }

  try {
    if (state.bridge.available) {
      const res = await fetch('/api/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mac ? { mac } : {}),
      });
      const data = await res.json();
      if (data?.status) applyBridgeStatus(data.status);
      if (data.ok) {
        navigate('device');
        showToast('Connected!');
      } else if (openScanOnFail) {
        navigate('scan');
        showToast('Scanning nearby Bluetooth devices...');
        runBluetoothScan();
      } else {
        showToast('Open earbuds case or tap Scan');
      }
      return;
    }

    await ble.connect({ scanAll });
    if (state.ble.hasWriteChar) {
      await ble.writePacket(buildBatteryQueryPacket(), { label: 'BAT_QUERY' });
      showToast('Connected to earbuds');
    } else if (state.ble.connected) {
      showToast('Connected to earbuds');
    }
    navigate('device');
  } catch (err) {
    if (err.name !== 'NotFoundError') {
      appendLog({ dir: 'warn', message: `Connect error: ${err.message}` });
      showToast(err.message);
    }
  } finally {
    state.bridge.connectingMac = null;
    if (targetBtn) targetBtn.disabled = false;
    renderUI();
  }
}

els.connectBtn?.addEventListener('click', () => startConnect(true));

// Refresh battery (handled by refreshBatteryAction)
els.aboutRefreshBatBtn?.addEventListener('click', refreshBatteryAction);

// Noise Control buttons
document.querySelectorAll('.noise-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const mode = btn.dataset.anc;
    const ok = await sendControlPacket(buildAncModePacket(mode), `ANC_${mode.toUpperCase()}`);
    if (ok) {
      state.ancMode = mode;
      renderUI();
      showToast(`Noise control: ${ANC_LABELS[mode]}`);
    }
  });
});

// Sound Master EQ radio list (06 04 + 0F 01 readback — exact HeyMelody packets)
document.querySelectorAll('.eq-radio-row').forEach((row) => {
  row.addEventListener('click', async () => {
    const preset = row.dataset.eq;
    const ok = await sendControlPacket(buildEqPresetPacket(preset), `EQ_${preset.toUpperCase()}`);
    if (ok) {
      state.eqPreset = preset;
      state.eqConfirmed = true;
      renderUI();
      showToast(`EQ: ${EQ_LABELS[preset]}`);
      setTimeout(() => {
        sendControlPacket(buildEqQueryPacket(), 'EQ_QUERY').catch(() => {});
      }, 120);
    }
  });
});

// BassWave toggle (03 04 1D [00|01]) & -5..+5 slider (1B 04 FB 05 [INT8])
els.bassWaveToggle.addEventListener('change', async () => {
  state.bassWaveEnabled = els.bassWaveToggle.checked;
  renderBassWave();
  const ok = await sendControlPacket(
    buildBassWaveTogglePacket(state.bassWaveEnabled),
    state.bassWaveEnabled ? 'BASSWAVE_ON' : 'BASSWAVE_OFF',
  );
  if (ok) {
    setTimeout(() => {
      sendControlPacket(buildBassWaveToggleQueryPacket(), 'BW_TOGGLE_QUERY').catch(() => {});
    }, 120);
  }
});

els.bassWaveSlider?.addEventListener('input', () => {
  state.bassWave = Number(els.bassWaveSlider.value);
  renderBassWave();
});

els.bassWaveSlider?.addEventListener('change', async () => {
  const lvl = Math.max(-5, Math.min(5, Math.round(state.bassWave)));
  const ok = await sendControlPacket(buildBassWavePacket(lvl), `BASSWAVE_${lvl >= 0 ? `+${lvl}` : lvl}`);
  if (ok) {
    setTimeout(() => {
      sendControlPacket(buildBassWaveQueryPacket(), 'BW_LEVEL_QUERY').catch(() => {});
    }, 120);
  }
});

// HeyMelody-style Custom1 6-band interactive SVG Equalizer Modal
const EQ_SVG_W = 300;
const EQ_SVG_H = 200;
const EQ_PAD_TOP = 8;
const EQ_PAD_BOT = 8;
const EQ_BAND_COUNT = 6;

function eqBandX(i) {
  const step = EQ_SVG_W / EQ_BAND_COUNT;
  return step * i + step / 2;
}

function eqGainY(g) {
  const clamped = Math.max(-6, Math.min(6, g));
  const frac = (6 - clamped) / 12; // +6 -> 0 (top), -6 -> 1 (bottom)
  return EQ_PAD_TOP + frac * (EQ_SVG_H - EQ_PAD_TOP - EQ_PAD_BOT);
}

function yToGain(clientY) {
  const rect = els.eqGraphWrap.getBoundingClientRect();
  const relY = ((clientY - rect.top) / rect.height) * EQ_SVG_H;
  const frac = (relY - EQ_PAD_TOP) / (EQ_SVG_H - EQ_PAD_TOP - EQ_PAD_BOT);
  return Math.max(-6, Math.min(6, Math.round(6 - frac * 12)));
}

function renderCustomEqGraph() {
  if (!els.eqGridLines || !els.eqLinePath || !els.eqAreaPath || !els.eqNodesLayer) return;

  // Vertical hairline grid columns aligned with the 6 frequency labels
  if (!els.eqGridLines.childElementCount) {
    let lines = '';
    for (let i = 0; i < EQ_BAND_COUNT; i += 1) {
      const x = eqBandX(i).toFixed(1);
      lines += `<line x1="${x}" y1="${EQ_PAD_TOP}" x2="${x}" y2="${EQ_SVG_H - EQ_PAD_BOT}" />`;
    }
    els.eqGridLines.innerHTML = lines;
  }

  const pts = state.customEqGains.map((g, i) => ({ x: eqBandX(i), y: eqGainY(g), g }));
  const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const bottomY = (EQ_SVG_H - EQ_PAD_BOT).toFixed(1);
  const areaD = `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${bottomY} L ${pts[0].x.toFixed(1)} ${bottomY} Z`;

  els.eqLinePath.setAttribute('d', lineD);
  els.eqAreaPath.setAttribute('d', areaD);

  if (!els.eqNodesLayer.childElementCount) {
    for (let i = 0; i < EQ_BAND_COUNT; i += 1) {
      const hit = document.createElement('div');
      hit.className = 'eq-node-hit';
      hit.dataset.band = String(i);
      hit.style.left = `${(eqBandX(i) / EQ_SVG_W) * 100}%`;

      const dot = document.createElement('span');
      dot.className = 'eq-node-dot';

      const val = document.createElement('span');
      val.className = 'eq-node-val';

      hit.appendChild(dot);
      hit.appendChild(val);

      hit.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        hit.setPointerCapture(e.pointerId);
        hit.classList.add('dragging');
        const update = (ev) => {
          const next = yToGain(ev.clientY);
          if (state.customEqGains[i] !== next) {
            state.customEqGains[i] = next;
            renderCustomEqGraph();
          }
        };
        update(e);
        const onMove = (ev) => update(ev);
        const onUp = () => {
          hit.classList.remove('dragging');
          hit.removeEventListener('pointermove', onMove);
          hit.removeEventListener('pointerup', onUp);
          hit.removeEventListener('pointercancel', onUp);
        };
        hit.addEventListener('pointermove', onMove);
        hit.addEventListener('pointerup', onUp);
        hit.addEventListener('pointercancel', onUp);
      });

      els.eqNodesLayer.appendChild(hit);
    }
  }

  Array.from(els.eqNodesLayer.children).forEach((hit, i) => {
    const p = pts[i];
    const dot = hit.querySelector('.eq-node-dot');
    const val = hit.querySelector('.eq-node-val');
    const topPct = (p.y / EQ_SVG_H) * 100;
    if (dot) dot.style.top = `${topPct}%`;
    if (val) {
      val.style.top = `${topPct}%`;
      val.textContent = p.g > 0 ? `+${p.g}` : String(p.g);
    }
  });

  if (els.eqModalTitle) els.eqModalTitle.textContent = state.customEqName;
  if (els.customEqRowName) els.customEqRowName.textContent = state.customEqName;
  if (els.addCustomEqLabel) els.addCustomEqLabel.textContent = 'Edit equalizer';
  if (els.openCustomEqRow) els.openCustomEqRow.classList.remove('hidden');
  if (els.customEqRowDivider) els.customEqRowDivider.classList.remove('hidden');
}

function openCustomEqModal() {
  renderCustomEqGraph();
  els.customEqModal?.classList.remove('hidden');
  if (state.bridge.connected || state.ble.hasWriteChar) {
    sendControlPacket(buildCustomEqQueryPacket(), 'CUSTOM_EQ_QUERY').catch(() => {});
  }
}

function closeCustomEqModal() {
  els.eqModalTitleInput?.classList.add('hidden');
  els.eqModalTitle?.classList.remove('hidden');
  els.customEqModal?.classList.add('hidden');
}

els.addCustomEqBtn.addEventListener('click', openCustomEqModal);
els.eqModalCloseBtn?.addEventListener('click', closeCustomEqModal);
els.customEqModal?.addEventListener('click', (e) => {
  if (e.target === els.customEqModal) closeCustomEqModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && els.customEqModal && !els.customEqModal.classList.contains('hidden')) {
    closeCustomEqModal();
  }
});

els.eqModalResetBtn?.addEventListener('click', () => {
  state.customEqGains = [0, 0, 0, 0, 0, 0];
  renderCustomEqGraph();
  showToast('Reset to 0 dB');
});

els.eqModalEditBtn?.addEventListener('click', () => {
  if (!els.eqModalTitleInput || !els.eqModalTitle) return;
  els.eqModalTitleInput.value = state.customEqName;
  els.eqModalTitle.classList.add('hidden');
  els.eqModalTitleInput.classList.remove('hidden');
  els.eqModalTitleInput.focus();
  els.eqModalTitleInput.select();
});

function commitCustomEqRename() {
  if (!els.eqModalTitleInput || !els.eqModalTitle) return;
  const next = els.eqModalTitleInput.value.trim().slice(0, 16);
  if (next) state.customEqName = next;
  els.eqModalTitleInput.classList.add('hidden');
  els.eqModalTitle.classList.remove('hidden');
  renderCustomEqGraph();
}

els.eqModalTitleInput?.addEventListener('blur', commitCustomEqRename);
els.eqModalTitleInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    commitCustomEqRename();
  }
});

els.saveCustomEqBtn.addEventListener('click', async () => {
  const ok = await sendControlPacket(
    buildCustomEqPacket(state.customEqGains, state.customEqName),
    'CUSTOM_EQ_SAVE',
  );
  if (ok) {
    state.eqPreset = 'custom';
    state.eqConfirmed = true;
    renderUI();
    closeCustomEqModal();
    showToast(`${state.customEqName} saved to earbuds ✓`);
  }
});

let gtAnimTimer = null;
let gtRafId = null;

function playGtSound() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    // Refined deep superbike throttle rev sweep synced to needle acceleration
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(54, now);
    sub.frequency.exponentialRampToValueAtTime(165, now + 0.56);
    sub.frequency.exponentialRampToValueAtTime(128, now + 0.72);
    sub.frequency.exponentialRampToValueAtTime(148, now + 0.9);
    sub.frequency.exponentialRampToValueAtTime(64, now + 1.45);
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.exponentialRampToValueAtTime(0.18, now + 0.14);
    subGain.gain.exponentialRampToValueAtTime(0.14, now + 0.85);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.5);
    sub.connect(subGain).connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 1.25);

    // Faster high-energy turbine / superbike rev harmonic peaking right at redline (0.35s)
    [330, 495, 660].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq * 0.65, now + i * 0.02);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.28, now + 0.34 + i * 0.02);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.06, now + 0.62 + i * 0.02);
      g.gain.setValueAtTime(0.0001, now + i * 0.02);
      g.gain.exponentialRampToValueAtTime(0.032, now + 0.14 + i * 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + i * 0.02);
      osc.stop(now + 1.2);
    });

    setTimeout(() => ctx.close().catch(() => {}), 1400);
  } catch {}
}

// High-energy Realme GT Mode fiery-orange plasma ring + sapphire-blue underglow + rapid superbike speedometer launch
function startGtCanvasEngine(durationMs = 1650) {
  const canvas = els.gtCanvas;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  cancelAnimationFrame(gtRafId);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cx = w * 0.5;
  const cy = h * 0.5;
  const baseR = Math.min(w, h) * 0.22;
  const ringR = Math.max(124, Math.min(176, baseR));

  // High-velocity fiery needle sparks blasting outward (burst on ignition + redline hit!)
  const embers = Array.from({ length: 76 }, (_, idx) => {
    const angle = Math.random() * Math.PI * 2;
    const isRedlineBurst = idx >= 30;
    return {
      angle,
      speed: 210 + Math.random() * 380,
      len: 18 + Math.random() * 44,
      width: 0.9 + Math.random() * 1.9,
      delay: isRedlineBurst ? 0.32 + Math.random() * 0.24 : Math.random() * 0.26,
      life: 0.36 + Math.random() * 0.52,
      alpha: 0.55 + Math.random() * 0.45,
      hot: Math.random() > 0.55,
    };
  });

  // Fast energized plasma motes whipping along the ring circumference
  const motes = Array.from({ length: 88 }, () => ({
    angle: Math.random() * Math.PI * 2,
    speed: (Math.random() > 0.5 ? 1 : -1) * (1.2 + Math.random() * 2.4),
    radialOffset: (Math.random() - 0.5) * 20,
    size: 0.9 + Math.random() * 1.8,
    phase: Math.random() * Math.PI * 2,
  }));

  const startTime = performance.now();
  let lastT = startTime;

  // Superbike 240° tachometer sweep geometry (bottom-left 150° -> clockwise around top -> bottom-right 30°)
  const gaugeStart = Math.PI * (150 / 180);
  const gaugeSweep = Math.PI * (240 / 180);
  const tickCount = 48;

  // Launch-control throttle profile: instant bite at 0.04s -> slams redline at 0.35s -> razor limiter bounce!
  const getThrottleLevel = (timeSec) => {
    if (timeSec < 0.04) return 0;
    const revT = (timeSec - 0.04) / 0.31;
    if (revT < 1) {
      // Explosive superbike snap-acceleration curve
      return 1 - Math.pow(1 - revT, 3.2);
    }
    const holdT = timeSec - 0.35;
    // Crisp high-frequency rev-limiter bounce hugging redline (0.93..1.04)
    return Math.min(1.04, Math.max(0.9, 0.98 + Math.sin(holdT * 42) * 0.055 * Math.exp(-holdT * 1.7)));
  };

  const drawOrganicRing = (radius, amp, freqA, freqB, timeSec, stroke, lineW, blur, blurColor, alpha) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineW;
    ctx.shadowColor = blurColor;
    ctx.shadowBlur = blur;
    ctx.beginPath();
    const steps = 180;
    for (let i = 0; i <= steps; i += 1) {
      const a = (i / steps) * Math.PI * 2;
      const n =
        Math.sin(a * freqA + timeSec * 12.2) * amp +
        Math.sin(a * freqB - timeSec * 18.8) * (amp * 0.58) +
        Math.cos(a * 19 + timeSec * 25.4) * (amp * 0.38);
      const r = radius + n;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  };

  const tick = (now) => {
    const elapsed = now - startTime;
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    const timeSec = elapsed / 1000;
    const t = elapsed / durationMs;

    ctx.clearRect(0, 0, w, h);

    // Punchy fast ignition & crisp zoom-out exit
    const enter = Math.min(1, t / 0.11);
    const easeEnter = 1 - Math.pow(1 - enter, 4);
    const exit = t > 0.78 ? Math.max(0, 1 - (t - 0.78) / 0.22) : 1;
    const alpha = Math.min(1, t / 0.07) * exit;
    const redlineKick = timeSec >= 0.34 ? Math.exp(-(timeSec - 0.34) * 9.5) : 0;
    const curR = ringR * (0.8 + 0.2 * easeEnter + redlineKick * 0.045 + (t > 0.8 ? (t - 0.8) * 0.24 : 0));

    const rev = getThrottleLevel(timeSec);
    const needleAngle = gaugeStart + gaugeSweep * Math.min(1.04, rev);

    // Crisp damped micro-impact shake right when needle slams redline (0.34s..0.58s)
    let shakeX = 0;
    let shakeY = 0;
    if (timeSec >= 0.34 && timeSec < 0.62) {
      const decay = Math.exp(-(timeSec - 0.34) * 11);
      shakeX = Math.sin(timeSec * 120) * 3.4 * decay;
      shakeY = Math.cos(timeSec * 145) * 2.8 * decay;
    }

    ctx.save();
    ctx.translate(shakeX, shakeY);
    ctx.globalCompositeOperation = 'lighter';

    // 0) Expanding energy shockwave rings (ignition @ 0.0s + redline blast @ 0.34s)
    const drawShockwave = (startSec, durSec, maxScale, color, width) => {
      const st = (timeSec - startSec) / durSec;
      if (st <= 0 || st >= 1) return;
      const ease = 1 - Math.pow(1 - st, 3);
      const sr = curR * (0.96 + ease * (maxScale - 0.96));
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width * (1 - st * 0.75);
      ctx.globalAlpha = (1 - st) * (1 - st) * 0.9 * alpha;
      ctx.shadowColor = color;
      ctx.shadowBlur = 24;
      ctx.beginPath();
      ctx.arc(cx, cy, sr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    };
    drawShockwave(0.01, 0.42, 1.95, '#ff7a18', 6.5);
    drawShockwave(0.34, 0.52, 2.35, '#ffae42', 8.0);
    drawShockwave(0.37, 0.48, 2.1, '#6366f1', 4.5);

    // 1) Deep warm fiery radial ambient glow + peak redline energy flash
    const amb = ctx.createRadialGradient(cx, cy, curR * 0.4, cx, cy, curR * 2.15);
    amb.addColorStop(0, `rgba(255, 130, 36, ${(0.22 + rev * 0.14 + redlineKick * 0.24) * alpha})`);
    amb.addColorStop(0.48, `rgba(255, 76, 12, ${(0.18 + rev * 0.12 + redlineKick * 0.16) * alpha})`);
    amb.addColorStop(0.74, `rgba(124, 34, 6, ${(0.08 * alpha).toFixed(3)})`);
    amb.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = amb;
    ctx.beginPath();
    ctx.arc(cx, cy, curR * 2.15, 0, Math.PI * 2);
    ctx.fill();

    // 2) Sweeping sapphire-blue / electric-violet lower rim arc (high-contrast GT energy)
    const blueGrad = ctx.createRadialGradient(cx, cy + curR * 0.24, curR * 0.78, cx, cy + curR * 0.18, curR * 1.28);
    blueGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    blueGrad.addColorStop(0.56, `rgba(79, 70, 229, ${(0.52 + redlineKick * 0.24) * alpha})`);
    blueGrad.addColorStop(0.7, `rgba(129, 140, 248, ${(0.68 + redlineKick * 0.2) * alpha})`);
    blueGrad.addColorStop(0.84, `rgba(59, 130, 246, ${(0.28 * alpha).toFixed(3)})`);
    blueGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.strokeStyle = blueGrad;
    ctx.lineWidth = curR * 0.3;
    ctx.beginPath();
    ctx.arc(cx, cy, curR * 1.03, Math.PI * 0.1, Math.PI * 0.9);
    ctx.stroke();

    ctx.save();
    ctx.globalAlpha = Math.min(1, 0.92 + redlineKick * 0.15) * alpha;
    ctx.shadowColor = '#6366f1';
    ctx.shadowBlur = 28;
    const blueLine = ctx.createLinearGradient(cx - curR, cy + curR * 0.5, cx + curR, cy + curR * 0.5);
    blueLine.addColorStop(0, 'rgba(59,130,246,0)');
    blueLine.addColorStop(0.3, 'rgba(99,102,241,0.96)');
    blueLine.addColorStop(0.5, 'rgba(219,234,254,1)');
    blueLine.addColorStop(0.7, 'rgba(99,102,241,0.96)');
    blueLine.addColorStop(1, 'rgba(59,130,246,0)');
    ctx.strokeStyle = blueLine;
    ctx.lineWidth = 3.8;
    ctx.beginPath();
    ctx.arc(cx, cy, curR * 1.055, Math.PI * 0.14, Math.PI * 0.86);
    ctx.stroke();
    ctx.restore();

    // 3) Layered high-voltage organic fiery plasma corona ring
    const heat = 0.95 + 0.36 * Math.min(1, rev) + redlineKick * 0.45;
    drawOrganicRing(curR, 5.2 * heat, 7, 13, timeSec, 'rgba(255, 72, 0, 0.62)', 12.5, 38, '#ff4d00', alpha);
    drawOrganicRing(curR, 3.8 * heat, 9, 17, timeSec + 0.4, 'rgba(255, 118, 22, 0.92)', 5.4, 24, '#ff6a00', alpha);
    drawOrganicRing(curR, 2.3 * heat, 11, 23, timeSec - 0.3, 'rgba(255, 206, 128, 0.98)', 2.4, 12, '#ffae42', alpha);
    drawOrganicRing(curR, 1.2, 13, 29, timeSec + 1.1, 'rgba(255, 252, 245, 0.98)', 1.2, 5, '#ffffff', alpha);

    // 4) Superbike precision radial tachometer ticks (snap orange -> white-hot -> redline!)
    const tickOuterR = curR * 0.91;
    for (let i = 0; i <= tickCount; i += 1) {
      const frac = i / tickCount;
      const a = gaugeStart + gaugeSweep * frac;
      const isMajor = i % 6 === 0;
      const isRedline = frac >= 0.82;
      const lit = frac <= rev;
      const tickLen = isMajor ? curR * 0.125 : curR * 0.068;
      const r1 = tickOuterR - tickLen;
      const r2 = tickOuterR;
      const x1 = cx + Math.cos(a) * r1;
      const y1 = cy + Math.sin(a) * r1;
      const x2 = cx + Math.cos(a) * r2;
      const y2 = cy + Math.sin(a) * r2;

      ctx.save();
      ctx.lineCap = 'round';
      if (lit) {
        const stroke = isRedline ? '#ff3b30' : isMajor ? '#fff7ed' : '#ff942e';
        ctx.strokeStyle = stroke;
        ctx.shadowColor = isRedline ? '#ff2d20' : '#ff6a00';
        ctx.shadowBlur = isMajor || isRedline ? 16 : 8;
        ctx.lineWidth = isMajor ? 2.8 : 1.5;
        ctx.globalAlpha = (isMajor ? 1 : 0.88) * alpha;
      } else {
        ctx.strokeStyle = isRedline ? 'rgba(255, 59, 48, 0.36)' : 'rgba(255, 230, 200, 0.2)';
        ctx.lineWidth = isMajor ? 1.8 : 1.0;
        ctx.globalAlpha = alpha;
      }
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
    }

    // 5) Glowing power arc sweep trail behind the needle (Ducati / Ninja H2 cluster style)
    if (rev > 0.01) {
      const arcR = curR * 0.84;
      const redlineStart = gaugeStart + gaugeSweep * 0.82;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.shadowColor = rev >= 0.82 ? '#ff3b30' : '#ff6a00';
      ctx.shadowBlur = 22;
      ctx.strokeStyle = rev >= 0.82 ? 'rgba(255, 72, 48, 0.94)' : 'rgba(255, 146, 46, 0.94)';
      ctx.lineWidth = 4.2;
      ctx.globalAlpha = 0.88 * alpha;
      ctx.beginPath();
      ctx.arc(cx, cy, arcR, gaugeStart, Math.min(needleAngle, redlineStart));
      ctx.stroke();

      if (needleAngle > redlineStart) {
        ctx.strokeStyle = '#ff3b30';
        ctx.lineWidth = 4.8;
        ctx.globalAlpha = 1 * alpha;
        ctx.beginPath();
        ctx.arc(cx, cy, arcR, redlineStart, needleAngle);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 6) Razor-sharp glowing superbike analog speedometer needle + wide high-speed motion blur sweep
    const nInner = 58;
    const nOuter = curR * 0.95;
    const nx1 = cx + Math.cos(needleAngle) * nInner;
    const ny1 = cy + Math.sin(needleAngle) * nInner;
    const nx2 = cx + Math.cos(needleAngle) * nOuter;
    const ny2 = cy + Math.sin(needleAngle) * nOuter;

    const trailSpread = timeSec < 0.42 ? 0.48 : 0.1;
    const trailGrad = ctx.createRadialGradient(cx, cy, nInner, cx, cy, nOuter);
    trailGrad.addColorStop(0, 'rgba(255, 100, 20, 0)');
    trailGrad.addColorStop(1, `rgba(255, 130, 32, ${(timeSec < 0.42 ? 0.52 : 0.34) * alpha})`);
    ctx.save();
    ctx.fillStyle = trailGrad;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, nOuter, Math.max(gaugeStart, needleAngle - trailSpread), needleAngle);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    const perpX = -Math.sin(needleAngle);
    const perpY = Math.cos(needleAngle);
    ctx.save();
    ctx.shadowColor = rev >= 0.85 ? '#ff3b30' : '#ff7b1c';
    ctx.shadowBlur = 20;
    ctx.fillStyle = '#fffaf0';
    ctx.globalAlpha = 1 * alpha;
    ctx.beginPath();
    ctx.moveTo(nx1 + perpX * 2.9, ny1 + perpY * 2.9);
    ctx.lineTo(nx2, ny2);
    ctx.lineTo(nx1 - perpX * 2.9, ny1 - perpY * 2.9);
    ctx.closePath();
    ctx.fill();

    // Hot glowing needle tip flare
    ctx.fillStyle = rev >= 0.85 ? '#ff8a80' : '#fde68a';
    ctx.beginPath();
    ctx.arc(nx2, ny2, 3.9 + redlineKick * 2.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 7) Fast orbiting plasma motes accelerating with RPM
    const speedBoost = 1 + rev * 1.4;
    for (const m of motes) {
      m.angle += m.speed * speedBoost * dt;
      const flicker = 0.5 + 0.5 * Math.sin(timeSec * 11 + m.phase);
      const r = curR + m.radialOffset * Math.sin(timeSec * 3.4 + m.phase);
      const mx = cx + Math.cos(m.angle) * r;
      const my = cy + Math.sin(m.angle) * r;
      ctx.fillStyle = flicker > 0.7 ? '#fff7ed' : '#ff8c2a';
      ctx.globalAlpha = flicker * 0.85 * alpha;
      ctx.beginPath();
      ctx.arc(mx, my, m.size, 0, Math.PI * 2);
      ctx.fill();
    }

    // 8) Fast fiery needle sparks streaking outward
    ctx.lineCap = 'round';
    for (const e of embers) {
      const et = timeSec - e.delay;
      if (et <= 0 || et >= e.life) continue;
      const p = et / e.life;
      const dist = curR + e.speed * et;
      const tail = Math.max(curR, dist - e.len * (1 - p * 0.35));
      const x1 = cx + Math.cos(e.angle) * tail;
      const y1 = cy + Math.sin(e.angle) * tail;
      const x2 = cx + Math.cos(e.angle) * dist;
      const y2 = cy + Math.sin(e.angle) * dist;
      const ea = Math.sin(p * Math.PI) * e.alpha * alpha;
      const eg = ctx.createLinearGradient(x1, y1, x2, y2);
      eg.addColorStop(0, 'rgba(255, 86, 12, 0)');
      eg.addColorStop(1, e.hot ? `rgba(255, 244, 214, ${ea.toFixed(3)})` : `rgba(255, 174, 66, ${ea.toFixed(3)})`);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = eg;
      ctx.lineWidth = e.width;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }

    ctx.restore();

    if (elapsed < durationMs) {
      gtRafId = requestAnimationFrame(tick);
    } else {
      ctx.clearRect(0, 0, w, h);
    }
  };

  gtRafId = requestAnimationFrame(tick);
}

function playGameModeAnimation(enabled) {
  clearTimeout(gtAnimTimer);
  cancelAnimationFrame(gtRafId);
  if (enabled && els.gameModeOverlay) {
    els.gameModeOffPill?.classList.add('hidden');
    els.gameModeOverlay.classList.add('hidden');
    void els.gameModeOverlay.offsetWidth;
    els.gameModeOverlay.classList.remove('hidden');
    playGtSound();
    startGtCanvasEngine(1650);
    gtAnimTimer = setTimeout(() => {
      cancelAnimationFrame(gtRafId);
      els.gameModeOverlay.classList.add('hidden');
    }, 1700);
  } else if (!enabled && els.gameModeOffPill) {
    els.gameModeOverlay?.classList.add('hidden');
    els.gameModeOffPill.classList.add('hidden');
    void els.gameModeOffPill.offsetWidth;
    els.gameModeOffPill.classList.remove('hidden');
    gtAnimTimer = setTimeout(() => {
      els.gameModeOffPill.classList.add('hidden');
    }, 1200);
  }
}

// Game mode toggle (03 04 06 [00|01] — emits live 04 02 event 0x05 [00|01])
els.gameModeToggle.addEventListener('change', async () => {
  const enabled = els.gameModeToggle.checked;
  const ok = await sendControlPacket(buildGameModePacket(enabled), enabled ? 'GAME_ON' : 'GAME_OFF');
  if (ok) {
    state.gameMode = enabled;
    playGameModeAnimation(enabled);
    setTimeout(() => {
      sendControlPacket(buildBassWaveToggleQueryPacket(), 'FLAGS_QUERY').catch(() => {});
    }, 120);
  } else {
    els.gameModeToggle.checked = state.gameMode;
  }
});

// Earbud controls Left/Right + gestures
document.querySelectorAll('.lr-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.activeSide = btn.dataset.side;
    renderGestures();
  });
});

const GESTURE_OPTIONS = {
  single: ['Play/Pause', 'None'],
  double: ['Previous', 'Next', 'Play/Pause', 'Voice Assistant', 'None'],
  triple: ['Voice Assistant', 'Next', 'Previous', 'Play/Pause', 'None'],
  hold: ['Noise cancellation / Off / Transparency', 'None'],
  longHold: ['Switch devices', 'Voice Assistant', 'None'],
};

const gestureModal = document.getElementById('gestureModal');
const gestureModalTitle = document.getElementById('gestureModalTitle');
const gestureModalOptions = document.getElementById('gestureModalOptions');
const gestureModalCloseBtn = document.getElementById('gestureModalCloseBtn');
let activeGesturePickerKey = null;

function getGestureTitle(key, side) {
  const word = side === 'right' ? 'right' : 'left';
  if (key === 'single') return `Single-tap ${word} earbud`;
  if (key === 'double') return `Double-tap ${word} earbud`;
  if (key === 'triple') return `Triple-tap ${word} earbud`;
  if (key === 'hold') return 'Touch and hold';
  return 'Long touch and hold';
}

function closeGestureModal() {
  gestureModal?.classList.add('hidden');
  activeGesturePickerKey = null;
}

async function applyGestureSelection(key, nextVal) {
  const side = state.activeSide;
  const prevVal = state.gestures[side][key];
  const prevMask = state.holdCycleMask;
  closeGestureModal();

  if (key === 'hold') {
    const otherSide = side === 'left' ? 'right' : 'left';
    const otherUsesCycle = state.gestures[otherSide].hold === 'Noise control';
    const nextMask = nextVal === 'None' ? (otherUsesCycle ? (state.holdCycleMask || 0x07) : 0x00) : 0x07;
    const actionVal = nextVal === 'None' ? 'None' : 'Noise control';
    const pkt = buildGestureSetPacket(side, 'hold', actionVal);
    state.gestures[side].hold = actionVal;
    state.holdCycleMask = nextMask;
    renderGestures();

    let ok = true;
    if (pkt) ok = await sendControlPacket(pkt, `GESTURE_${side.toUpperCase()}_HOLD`);
    let okMask = true;
    if (nextVal !== 'None' || !otherUsesCycle) {
      await new Promise((r) => setTimeout(r, 80));
      okMask = await sendControlPacket(buildHoldCycleSetPacket(nextMask), `HOLD_CYCLE_${nextMask.toString(16).toUpperCase()}`);
    }
    if (ok && okMask) {
      setTimeout(syncGesturesFromBuds, 180);
    } else {
      state.gestures[side].hold = prevVal;
      state.holdCycleMask = prevMask;
      renderGestures();
    }
    return;
  }

  const pkt = buildGestureSetPacket(side, key, nextVal);
  if (!pkt) {
    showToast('Unsupported action on this firmware');
    renderGestures();
    return;
  }

  state.gestures[side][key] = nextVal;
  renderGestures();
  const ok = await sendControlPacket(pkt, `GESTURE_${side.toUpperCase()}_${key.toUpperCase()}`);
  if (ok) {
    setTimeout(syncGesturesFromBuds, 140);
  } else {
    state.gestures[side][key] = prevVal;
    renderGestures();
  }
}

function openGestureModal(key) {
  if (!gestureModal || !gestureModalOptions || !gestureModalTitle) return;
  const side = state.activeSide;
  const rawVal = state.gestures[side][key];
  const currentVal = key === 'hold' ? getDisplayedHoldLabel(rawVal) : rawVal;
  const opts = GESTURE_OPTIONS[key] || ['None'];

  activeGesturePickerKey = key;
  gestureModalTitle.textContent = getGestureTitle(key, side);
  gestureModalOptions.innerHTML = opts
    .map((label) => {
      const isActive = label === currentVal;
      return `
        <button class="gesture-option-btn ${isActive ? 'active' : ''}" type="button" data-option="${escapeHtml(label)}">
          <span>${escapeHtml(label)}</span>
          <span class="radio-ring" aria-hidden="true"></span>
        </button>`;
    })
    .join('');

  gestureModalOptions.querySelectorAll('[data-option]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const chosen = btn.dataset.option;
      if (activeGesturePickerKey) applyGestureSelection(activeGesturePickerKey, chosen);
    });
  });

  gestureModal.classList.remove('hidden');
}

gestureModalCloseBtn?.addEventListener('click', closeGestureModal);
gestureModal?.addEventListener('click', (e) => {
  if (e.target === gestureModal) closeGestureModal();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && gestureModal && !gestureModal.classList.contains('hidden')) {
    closeGestureModal();
  }
});

document.querySelectorAll('.gesture-row').forEach((row) => {
  row.addEventListener('click', () => {
    const key = row.dataset.gesture;
    if (key) openGestureModal(key);
  });
});

async function copyText(text, okMsg) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMsg);
  } catch {
    showToast('Copy failed — select manually');
  }
}

els.copySchemeBtn?.addEventListener('click', () => copyText(els.bluefySchemeUrl?.textContent || '', 'Bluefy URL copied'));
els.copyLanBtn?.addEventListener('click', () => copyText(els.lanBridgeUrl?.textContent || location.origin, 'Wi-Fi URL copied'));

function handleRxHexChunk(hex, timeStr) {
  try {
    const rawBytes = parseHexInput(hex);
    const frames = splitOpoFrames(rawBytes);
    for (const frame of frames) {
      const parsed = parseOpoNotification(frame);
      if (parsed?.type === 'battery') {
        // When both buds are out of the case, Nord Buds 2 omit Case (0x03) because the case has no Bluetooth.
        // Do NOT keep a stale/frozen Case % or charging ⚡ badge on screen!
        const caseMissing = !parsed.case && parsed.left && parsed.right;
        state.battery = {
          left: parsed.left ?? state.battery.left,
          right: parsed.right ?? state.battery.right,
          case: caseMissing ? null : (parsed.case ?? state.battery.case),
        };
        if (caseMissing) {
          state.presence.case = null;
        }
        state.lastRxTime = timeStr || new Date().toLocaleTimeString([], { hour12: false });
        renderBattery();
      } else if (parsed?.type === 'presence' && parsed.presence) {
        state.presence = {
          left: parsed.presence.left ?? state.presence.left,
          right: parsed.presence.right ?? state.presence.right,
          case: parsed.presence.case ?? state.presence.case,
        };
        state.lastRxTime = timeStr || new Date().toLocaleTimeString([], { hour12: false });
        renderBattery();
      } else if (parsed?.type === 'anc' && parsed.mode) {
        state.ancMode = parsed.mode;
        state.lastRxTime = timeStr || new Date().toLocaleTimeString([], { hour12: false });
      } else if (parsed?.type === 'eq' && parsed.preset) {
        state.eqPreset = parsed.preset;
        state.eqConfirmed = true;
        state.lastRxTime = timeStr || new Date().toLocaleTimeString([], { hour12: false });
        renderUI();
      } else if (parsed?.type === 'basswave') {
        state.bassWave = parsed.level;
        state.eqConfirmed = true;
        state.lastRxTime = timeStr || new Date().toLocaleTimeString([], { hour12: false });
        renderBassWave();
      } else if (parsed?.type === 'gamemode') {
        state.gameMode = !!parsed.enabled;
        if (els.gameModeToggle) els.gameModeToggle.checked = state.gameMode;
        state.lastRxTime = timeStr || new Date().toLocaleTimeString([], { hour12: false });
      } else if (parsed?.type === 'feature_flags') {
        if (parsed.bassWaveEnabled !== undefined) {
          state.bassWaveEnabled = parsed.bassWaveEnabled;
          state.eqConfirmed = true;
          renderBassWave();
        }
        if (parsed.gameModeEnabled !== undefined) {
          state.gameMode = parsed.gameModeEnabled;
          if (els.gameModeToggle) els.gameModeToggle.checked = state.gameMode;
        }
        state.lastRxTime = timeStr || new Date().toLocaleTimeString([], { hour12: false });
      } else if (parsed?.type === 'custom_eq') {
        state.customEqName = parsed.name || 'Custom1';
        state.customEqGains = parsed.gains.slice(0, 6);
        if (parsed.active) state.eqPreset = 'custom';
        renderCustomEqGraph();
        if (parsed.active) renderUI();
      } else if (parsed?.type === 'gestures') {
        state.gestures = {
          left: { ...state.gestures.left, ...parsed.left },
          right: { ...state.gestures.right, ...parsed.right },
        };
        state.gesturesSynced = true;
        state.lastRxTime = timeStr || new Date().toLocaleTimeString([], { hour12: false });
        renderGestures();
      } else if (parsed?.type === 'hold_cycle') {
        state.holdCycleMask = parsed.mask;
        state.lastRxTime = timeStr || new Date().toLocaleTimeString([], { hour12: false });
        renderGestures();
      } else if (parsed?.type === 'ack') {
        if (parsed.ok) {
          if (parsed.category === 0x05) state.eqConfirmed = true;
          showToast('Confirmed by earbuds ✓');
        } else {
          showToast(`Rejected by earbuds (status 0x${parsed.status.toString(16).padStart(2, '0')})`);
        }
      }
    }
  } catch {}
}

let bridgePollTimer = null;
function applyBridgeStatus(data) {
  const wasConnected = state.bridge.connected;
  state.bridge.available = true;
  if (typeof data.btRadioOn === 'boolean') state.bridge.btRadioOn = data.btRadioOn;
  state.bridge.connected = !!data.connected;
  state.bridge.reconnecting = !!data.reconnecting;
  state.bridge.deviceName = data.deviceName || null;
  state.bridge.mac = data.mac || null;
  state.bridge.uuid = data.uuid || null;
  state.bridge.channel = data.channel ?? null;
  state.bridge.lanUrls = Array.isArray(data.lanUrls) ? data.lanUrls : [];
  state.bridge.devices = Array.isArray(data.devices) ? data.devices : [];

  if (Array.isArray(data.logs)) {
    for (const l of data.logs) {
      if (l.id > state.bridge.lastLogId) {
        state.bridge.lastLogId = l.id;
        appendLog({ dir: l.dir, message: `[RFCOMM] ${l.message}` });
        // Only treat RX packets as live when RFCOMM is actively connected RIGHT NOW
        if (l.dir === 'rx' && l.message && state.bridge.connected) {
          handleRxHexChunk(l.message, l.time);
        }
      }
    }
  }

  if (Array.isArray(data.rx) && state.bridge.connected) {
    for (const hex of data.rx) {
      handleRxHexChunk(hex);
    }
  }

  if (state.bridge.connected && !wasConnected) {
    state.bridge.manualDisconnected = false;
    if (state.demoMode) state.demoMode = false;
    state.bridge.handshakeSent = true;
    setTimeout(syncEqStateFromBuds, 550);
    setTimeout(syncGesturesFromBuds, 1100);
    if (state.currentView === 'onboarding' || state.currentView === 'scan') {
      navigate('device');
    }
  } else if (!state.bridge.connected) {
    state.bridge.handshakeSent = false;
    state.battery = { left: null, right: null, case: null };
    state.presence = { left: null, right: null, case: null };
    state.gestures = emptyGestures();
    state.holdCycleMask = null;
    state.gesturesSynced = false;
    state.lastRxTime = null;
    state.ancMode = null;
    state.eqConfirmed = false;
  }

  renderUI();
}

async function pollBridgeStatus() {
  try {
    const res = await fetch(`/api/status?since=${state.bridge.lastLogId}`, { cache: 'no-store' });
    if (!res.ok) return false;
    const data = await res.json();
    if (!data?.bridge) return false;
    applyBridgeStatus(data);
    return true;
  } catch {
    return false;
  }
}

// Clear any stale cached values from earlier versions — show ONLY real live RX data
try {
  localStorage.removeItem('nord_buds_2_last_battery');
  localStorage.removeItem('nord_buds_2_last_presence');
  localStorage.removeItem('nord_buds_2_gestures');
} catch {}

function getInitialView() {
  try {
    const last = localStorage.getItem('nord_buds_2_last_view');
    const valid = new Set(['device', 'controls', 'eq', 'features']);
    if (last && valid.has(last)) return last;
    if (localStorage.getItem('nord_buds_2_onboarded') === '1') return 'device';
  } catch {}
  // Always open straight to the Device dashboard on Windows PC / desktop viewports
  if (window.matchMedia('(min-width: 820px)').matches) return 'device';
  return 'onboarding';
}

initEnvironment();
appendLog({ dir: 'info', message: 'Checking Windows RFCOMM bridge...' });
renderUI();
navigate(getInitialView());

pollBridgeStatus().then((hasBridge) => {
  if (hasBridge) {
    els.envBanner.classList.add('hidden');
    bridgePollTimer = setInterval(pollBridgeStatus, 1400);
    setTimeout(() => checkForAppUpdate(false), 2500);
    return;
  }
  appendLog({ dir: 'info', message: 'No local RFCOMM bridge detected — using Web Bluetooth / Demo.' });
  ble.tryAutoReconnect().then((ok) => {
    if (ok) {
      if (state.ble.hasWriteChar) {
        ble.writePacket(buildBatteryQueryPacket(), { label: 'BAT_QUERY' }).catch(() => {});
      }
      navigate('device');
      showToast('Reconnected automatically');
    }
  });
});

// ================= IN-APP AUTO-UPDATER (DESKTOP APP) =================
const updateBanner = document.getElementById('updateBanner');
const updateTitle = document.getElementById('updateTitle');
const updateNotes = document.getElementById('updateNotes');
const updateNowBtn = document.getElementById('updateNowBtn');
const updateLaterBtn = document.getElementById('updateLaterBtn');
const sbCheckUpdateBtn = document.getElementById('sbCheckUpdateBtn');
const sbUpdatesBtn = document.getElementById('sbUpdatesBtn');
const sbBuildVersion = document.getElementById('sbBuildVersion');
let pendingUpdateInfo = null;

function showUpdateBanner(info) {
  if (!info || !updateBanner || !updateTitle || !updateNotes) return;
  updateTitle.textContent = `Update available · v${info.latestVersion}`;
  updateNotes.textContent = info.notes || 'A newer version of MyBuds2 is ready to install.';
  updateBanner.classList.remove('hidden');
  if (updateNowBtn) {
    updateNowBtn.disabled = false;
    updateNowBtn.textContent = 'Update now';
  }
  if (updateLaterBtn) updateLaterBtn.disabled = false;
}

async function checkForAppUpdate(manual = false) {
  if (!state.bridge.available) return;
  try {
    const res = await fetch('/api/update/check', { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    if (data.currentVersion && sbBuildVersion) {
      sbBuildVersion.textContent = `v${data.currentVersion}`;
    }
    if (data.available) {
      pendingUpdateInfo = data;
      sbUpdatesBtn?.classList.remove('hidden');
      showUpdateBanner(data);
    } else {
      pendingUpdateInfo = null;
      sbUpdatesBtn?.classList.add('hidden');
      if (manual) {
        showToast(data.offline ? 'Offline — working with Bluetooth only' : `Up to date (v${data.currentVersion || '1.0.71'})`);
      }
    }
  } catch {
    if (manual) showToast('Offline — working with Bluetooth only');
  }
}

updateLaterBtn?.addEventListener('click', () => {
  updateBanner?.classList.add('hidden');
  if (pendingUpdateInfo) {
    sbUpdatesBtn?.classList.remove('hidden');
  }
});

sbUpdatesBtn?.addEventListener('click', () => {
  if (pendingUpdateInfo) {
    showUpdateBanner(pendingUpdateInfo);
  } else {
    checkForAppUpdate(true);
  }
});

updateNowBtn?.addEventListener('click', async () => {
  if (!updateNowBtn) return;
  updateNowBtn.disabled = true;
  if (updateLaterBtn) updateLaterBtn.disabled = true;
  updateNowBtn.textContent = 'Downloading...';
  try {
    const res = await fetch('/api/update/install', { method: 'POST' });
    const data = await res.json();
    if (data?.ok) {
      updateNowBtn.textContent = 'Installing & restarting...';
    } else {
      showToast(data?.error || 'Update failed');
      updateNowBtn.disabled = false;
      if (updateLaterBtn) updateLaterBtn.disabled = false;
      updateNowBtn.textContent = 'Update now';
    }
  } catch {
    showToast('Could not download update');
    updateNowBtn.disabled = false;
    if (updateLaterBtn) updateLaterBtn.disabled = false;
    updateNowBtn.textContent = 'Update now';
  }
});

sbCheckUpdateBtn?.addEventListener('click', () => checkForAppUpdate(true));
