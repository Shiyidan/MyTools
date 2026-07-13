const elements = {
  primaryFill: document.getElementById('primaryFill'),
  primaryPct: document.getElementById('primaryPct'),
  primaryReset: document.getElementById('primaryReset'),
  statusText: document.getElementById('statusText'),
  updatedText: document.getElementById('updatedText'),
  refresh: document.getElementById('refresh'),
  close: document.getElementById('close'),
};

function shortTime(iso) {
  if (!iso) return '--:--';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

function setMeter(fill, label, value) {
  if (!Number.isFinite(value)) {
    fill.style.height = '0%';
    label.textContent = '--';
    return;
  }

  const rounded = Math.round(value);
  fill.style.height = `${Math.max(0, Math.min(100, rounded))}%`;
  label.textContent = String(rounded);
}

async function refresh() {
  elements.refresh.disabled = true;
  elements.statusText.textContent = 'Reading';
  elements.updatedText.textContent = '';

  try {
    const data = await window.codexEnergy.refreshQuota();
    if (!data.ok) {
      setMeter(elements.primaryFill, elements.primaryPct, null);
      elements.primaryReset.textContent = '--:--';
      elements.statusText.textContent = 'No data';
      elements.updatedText.textContent = '';
      return;
    }

    setMeter(elements.primaryFill, elements.primaryPct, data.primary.remaining);
    elements.primaryReset.textContent = shortTime(data.primary.resetAt);
    elements.statusText.textContent = 'update';
    elements.updatedText.textContent = '';
  } catch {
    elements.statusText.textContent = 'Failed';
    elements.updatedText.textContent = '';
  } finally {
    elements.refresh.disabled = false;
  }
}

elements.refresh.addEventListener('click', refresh);
elements.close.addEventListener('click', () => window.codexEnergy.close());

refresh();
