import { privateFetch } from './access';

type Device = { name?: string; address?: string; id: string };
const { t } = window.HollyLocale;
const form = document.querySelector<HTMLFormElement>('#pairing')!;
const statusMessage = document.querySelector<HTMLElement>('#pairing-status')!;
const deviceField = document.querySelector<HTMLElement>('#device-field')!;
const device = form.querySelector<HTMLSelectElement>('[name=pairingId]')!;
const submit = form.querySelector('button')!;

function showDevices(devices: Device[]) {
  device.replaceChildren(new Option(t('Choose a device'), ''));
  for (const entry of devices) {
    const label = [entry.name || 'Moonlight', entry.address].filter(Boolean).join(' · ');
    device.add(new Option(label, entry.id));
  }
  device.disabled = !devices.length;
  device.required = devices.length > 0;
  deviceField.hidden = !devices.length;
}

form.addEventListener('submit', (event) => {
  void submitForm(event);
});
async function submitForm(event: SubmitEvent) {
  event.preventDefault();
  submit.disabled = true;
  statusMessage.textContent = t('Pairing…');
  try {
    const response = await privateFetch('/api/moonlight/pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pin: form.querySelector<HTMLInputElement>('[name=pin]')!.value,
        name: form.querySelector<HTMLInputElement>('[name=name]')!.value,
        pairingId: device.value || null,
      }),
      signal: AbortSignal.timeout(16000),
    });
    const result = (await response.json().catch(() => ({}))) as {
      paired?: boolean;
      code: 'invalid_pin' | 'multiple_pending' | 'no_pending_pairing' | 'session_not_running';
      devices: Device[];
    };
    if (response.ok && result.paired) {
      form.reset();
      showDevices([]);
      statusMessage.textContent = t(
        'Device paired. Select Desktop in Moonlight to open the Windows gaming desktop.',
      );
    } else if (result.code === 'multiple_pending') {
      showDevices(result.devices);
      statusMessage.textContent = t('Several devices are waiting for a PIN. Choose yours.');
      device.focus();
    } else {
      if (result.code === 'no_pending_pairing') showDevices([]);
      statusMessage.textContent =
        {
          invalid_pin: t('Incorrect PIN. Check the code in Moonlight.'),
          no_pending_pairing: t(
            'No pending requests. Select the PC in Moonlight and keep the PIN on screen.',
          ),
          session_not_running: t(
            'The gaming session is closed. Select Play with Moonlight in HollyPlay.',
          ),
        }[result.code] ?? t('Pairing is unavailable. Try again in a moment.');
    }
  } catch {
    statusMessage.textContent = t('Pairing is unavailable. Try again in a moment.');
  } finally {
    submit.disabled = false;
  }
}
