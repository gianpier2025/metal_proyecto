import {
  renderTrabajadoresView,
  renderTrabajadoresTable,
  renderTrabajadorModal,
  renderExpedienteModal,
} from '../views/trabajadoresView.js';
import { trabajadoresService } from '../services/trabajadoresService.js';
import { asistenciaService } from '../services/asistenciaService.js';
import { documentosService } from '../services/documentosService.js';
import { store } from '../utils/Store.js';
import { toast } from '../utils/Toast.js';
import { debounce, todayISO, escapeHTML, calcularHorasTrabajador } from '../utils/helpers.js';
import * as bootstrap from 'bootstrap';
import { canManage } from '../utils/accessControl.js';

let currentTrabajadores = [];
let modalInstance = null;
let expedienteModalInstance = null;

export async function trabajadoresController(container) {
  const puedeGestionar = canManage(store.get().currentUser?.role, 'trabajadores');
  currentTrabajadores = await trabajadoresService.search('');
  renderTrabajadoresView(container, puedeGestionar);

  const tbody = document.getElementById('tbodyTrabajadores');
  const emptyEl = document.getElementById('trabajadoresEmpty');
  const searchInput = document.getElementById('searchTrabajador');

  async function loadTrabajadores(query = '') {
    currentTrabajadores = await trabajadoresService.search(query);
    renderTrabajadoresTable(tbody, emptyEl, currentTrabajadores, puedeGestionar);
    bindRowActions();
  }

  renderTrabajadoresTable(tbody, emptyEl, currentTrabajadores, puedeGestionar);
  bindRowActions();

  const handleSearch = debounce(async (e) => {
    await loadTrabajadores(e.target.value);
  }, 250);
  searchInput.addEventListener('input', handleSearch);

  document.getElementById('btnNuevoTrabajador')?.addEventListener('click', () => openModal(false));

  function bindRowActions() {
    tbody.querySelectorAll('.btnExpediente').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = currentTrabajadores.find((worker) => worker.id === btn.dataset.id);
        if (t) openExpedienteModal(t).catch((error) => toast(error.message || 'No se pudo cargar el expediente', 'danger'));
      });
    });
    tbody.querySelectorAll('.btnEditar').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = currentTrabajadores.find((worker) => worker.id === btn.dataset.id);
        if (t) openModal(true, t);
      });
    });
    tbody.querySelectorAll('.btnDesactivar').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = currentTrabajadores.find((worker) => worker.id === btn.dataset.id);
        if (t) confirmDeactivate(t);
      });
    });
    tbody.querySelectorAll('.btnActivar').forEach((btn) => {
      btn.addEventListener('click', () => activateWorker(btn));
    });
  }
}

function openModal(isEdit, trabajador = null) {
  if (modalInstance) {
    modalInstance.hide();
    const existing = document.getElementById('trabajadorModal');
    if (existing) existing.remove();
  }

  const wrapper = document.createElement('div');
  wrapper.innerHTML = renderTrabajadorModal(isEdit, trabajador);
  document.body.appendChild(wrapper.firstElementChild);

  const modalEl = document.getElementById('trabajadorModal');
  modalInstance = new bootstrap.Modal(modalEl);
  modalInstance.show();

  modalEl.addEventListener('hidden.bs.modal', () => {
    modalEl.remove();
    modalInstance = null;
  });

  const saveBtn = document.getElementById('btnGuardarTrabajador');
  saveBtn.addEventListener('click', () => handleSave(isEdit));

  if (!isEdit) {
    document.getElementById('btnConsultarDni')?.addEventListener('click', handleConsultarDni);
    document.getElementById('trDni')?.addEventListener('input', () => {
      const feedback = document.getElementById('dniLookupFeedback');
      if (feedback) feedback.textContent = '';
    });
  }
  const phoneField = document.getElementById('trTelefono');
  phoneField?.addEventListener('input', () => {
    phoneField.value = phoneField.value.replace(/\D/g, '').slice(0, 9);
  });
  phoneField?.addEventListener('blur', () => {
    if (phoneField.value && !/^\d{9}$/.test(phoneField.value)) phoneField.classList.add('is-invalid');
    else phoneField.classList.remove('is-invalid');
  });
}

async function handleConsultarDni(event) {
  const dniField = document.getElementById('trDni');
  const button = event.currentTarget;
  const dni = dniField.value.trim();
  dniField.classList.remove('is-invalid');
  const feedback = document.getElementById('dniLookupFeedback');
  if (!/^\d{8}$/.test(dni)) {
    dniField.classList.add('is-invalid');
    if (feedback) {
      feedback.className = 'small mt-2 text-danger';
      feedback.textContent = 'Revisa el número: se requieren exactamente 8 dígitos.';
    }
    toast('Ingresa un DNI válido de 8 dígitos', 'warning');
    dniField.focus();
    return;
  }

  button.disabled = true;
  button.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Consultando...';
  if (feedback) {
    feedback.className = 'small mt-2 text-muted';
    feedback.textContent = 'Buscando los datos del DNI...';
  }
  try {
    const person = await trabajadoresService.consultarDni(dni);
    if (person.dni !== dni) throw new Error('El servicio devolvió datos para un DNI distinto.');
    document.getElementById('trNombres').value = person.nombres || '';
    document.getElementById('trApellidos').value = [person.apellidoPaterno, person.apellidoMaterno].filter(Boolean).join(' ');
    const direccion = document.getElementById('trDireccion');
    if (!direccion.value.trim()) direccion.value = person.direccion || '';
    if (feedback) {
      feedback.className = 'small mt-2 text-success';
      feedback.innerHTML = '<i class="bi bi-check-circle-fill me-1"></i>Datos encontrados. Revísalos y continúa con la información laboral.';
    }
    document.getElementById('trNombres')?.focus({ preventScroll: true });
    document.getElementById('trNombres')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast('Datos encontrados. Revísalos antes de registrar al trabajador.', 'success');
  } catch (error) {
    if (feedback) {
      feedback.className = 'small mt-2 text-danger';
      feedback.textContent = error.message || 'No se pudo consultar el DNI. Puedes completar los datos manualmente.';
    }
    toast(error.message || 'No se pudo consultar el DNI', 'danger');
  } finally {
    button.disabled = false;
    button.innerHTML = '<i class="bi bi-search me-1"></i>Consultar DNI';
  }
}

function handleSave(isEdit) {
  const form = document.getElementById('trabajadorForm');
  const fields = {
    nombres: document.getElementById('trNombres'),
    apellidos: document.getElementById('trApellidos'),
    dni: document.getElementById('trDni'),
    cargo: document.getElementById('trCargo'),
    estado: document.getElementById('trEstado'),
    telefono: document.getElementById('trTelefono'),
    email: document.getElementById('trEmail'),
    fechaIngreso: document.getElementById('trFechaIngreso'),
    salarioBase: document.getElementById('trSalario'),
    tarifaPorHora: document.getElementById('trTarifa'),
    direccion: document.getElementById('trDireccion'),
  };

  let valid = true;
  Object.values(fields).forEach((f) => f.classList.remove('is-invalid'));

  if (!fields.nombres.value.trim()) { fields.nombres.classList.add('is-invalid'); valid = false; }
  if (!fields.apellidos.value.trim()) { fields.apellidos.classList.add('is-invalid'); valid = false; }
  if (!fields.dni.value.trim() || !/^\d{8}$/.test(fields.dni.value.trim())) { fields.dni.classList.add('is-invalid'); valid = false; }
  if (!fields.cargo.value) { fields.cargo.classList.add('is-invalid'); valid = false; }
  if (fields.tarifaPorHora.value === '' || Number(fields.tarifaPorHora.value) < 0) {
    fields.tarifaPorHora.classList.add('is-invalid'); valid = false;
  }
  if (fields.email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.email.value.trim())) {
    fields.email.classList.add('is-invalid'); valid = false;
  }
  if (fields.telefono.value.trim() && !/^\d{9}$/.test(fields.telefono.value.trim())) {
    fields.telefono.classList.add('is-invalid'); valid = false;
  }

  if (!valid) {
    toast('Complete los campos resaltados', 'danger');
    return;
  }

  const data = {
    nombres: fields.nombres.value.trim(),
    apellidos: fields.apellidos.value.trim(),
    dni: fields.dni.value.trim(),
    cargo: fields.cargo.value,
    estado: fields.estado.value,
    telefono: fields.telefono.value.trim(),
    email: fields.email.value.trim(),
    fechaIngreso: fields.fechaIngreso.value || todayISO(),
    salarioBase: parseInt(fields.salarioBase.value, 10) || 0,
    tarifaPorHora: parseFloat(fields.tarifaPorHora.value) || 0,
    direccion: fields.direccion.value.trim(),
  };

  const saveBtn = document.getElementById('btnGuardarTrabajador');
  saveBtn.disabled = true;
  saveBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Guardando...';

  const id = document.getElementById('trabajadorId').value;
  const op = isEdit
    ? trabajadoresService.update(id, data)
    : trabajadoresService.create(data);

  op.then(() => {
    toast(isEdit ? 'Trabajador actualizado' : 'Trabajador registrado', 'success');
    modalInstance.hide();
    refreshTable();
  }).catch((error) => {
    toast(error.message || 'Error al guardar el trabajador', 'danger');
    saveBtn.disabled = false;
    saveBtn.innerHTML = `<i class="bi bi-check-lg me-1"></i> ${isEdit ? 'Actualizar' : 'Registrar'}`;
  });
}

function confirmDeactivate(trabajador) {
  const wrapper = document.createElement('div');
  wrapper.innerHTML = `
    <div class="modal fade" tabindex="-1" id="confirmDeactivateModal">
      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content">
          <div class="modal-header">
            <h5 class="modal-title"><i class="bi bi-person-slash text-warning me-2"></i>Desactivar trabajador</h5>
            <button type="button" class="btn-close" data-bs-dismiss="modal"></button>
          </div>
          <div class="modal-body">
            <p>¿Deseas desactivar a <strong>${escapeHTML(trabajador.nombres)} ${escapeHTML(trabajador.apellidos)}</strong>?</p>
            <p style="font-size: 0.85rem; color: var(--db-gray)">El trabajador dejará de aparecer como activo. Sus datos, contratos y registros de asistencia se conservarán para el historial.</p>
          </div>
          <div class="modal-footer">
            <button type="button" class="btn-db-outline" data-bs-dismiss="modal">Cancelar</button>
            <button type="button" class="btn-db-primary" id="btnConfirmDeactivate"><i class="bi bi-person-slash me-1"></i> Desactivar</button>
          </div>
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(wrapper.firstElementChild);
  const modalEl = document.getElementById('confirmDeactivateModal');
  const modal = new bootstrap.Modal(modalEl);
  modal.show();

  modalEl.addEventListener('hidden.bs.modal', () => modalEl.remove());

  document.getElementById('btnConfirmDeactivate').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    button.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Desactivando...';
    try {
      await trabajadoresService.deactivate(trabajador.id);
      toast('Trabajador desactivado. Su historial se conservó.', 'success');
      modal.hide();
      await refreshTable();
    } catch (error) {
      toast(error.message || 'No se pudo desactivar al trabajador', 'danger');
      button.disabled = false;
      button.innerHTML = '<i class="bi bi-person-slash me-1"></i> Desactivar';
    }
  });
}

async function activateWorker(button) {
  const trabajador = currentTrabajadores.find((worker) => worker.id === button.dataset.id);
  if (!trabajador) return;

  button.disabled = true;
  button.innerHTML = '<span class="spinner-border spinner-border-sm"></span><span>Activando</span>';
  try {
    await trabajadoresService.activate(trabajador.id);
    toast('Trabajador activado. Su historial se conservó.', 'success');
    await refreshTable();
  } catch (error) {
    toast(error.message || 'No se pudo activar al trabajador', 'danger');
    button.disabled = false;
    button.innerHTML = '<i class="bi bi-person-check"></i><span>Activar</span>';
  }
}

async function refreshTable() {
  const tbody = document.getElementById('tbodyTrabajadores');
  const emptyEl = document.getElementById('trabajadoresEmpty');
  const searchInput = document.getElementById('searchTrabajador');
  if (!tbody) return;
  currentTrabajadores = await trabajadoresService.search(searchInput?.value || '');
  renderTrabajadoresTable(tbody, emptyEl, currentTrabajadores, canManage(store.get().currentUser?.role, 'trabajadores'));
  tbody.querySelectorAll('.btnExpediente').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = currentTrabajadores.find((worker) => worker.id === btn.dataset.id);
      if (t) openExpedienteModal(t).catch((error) => toast(error.message || 'No se pudo cargar el expediente', 'danger'));
    });
  });
  tbody.querySelectorAll('.btnEditar').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = currentTrabajadores.find((worker) => worker.id === btn.dataset.id);
      if (t) openModal(true, t);
    });
  });
  tbody.querySelectorAll('.btnDesactivar').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = currentTrabajadores.find((worker) => worker.id === btn.dataset.id);
      if (t) confirmDeactivate(t);
    });
  });
  tbody.querySelectorAll('.btnActivar').forEach((btn) => {
    btn.addEventListener('click', () => activateWorker(btn));
  });
}

async function openExpedienteModal(trabajador) {
  if (expedienteModalInstance) {
    expedienteModalInstance.hide();
    const existing = document.getElementById('expedienteModal');
    if (existing) existing.remove();
  }

  const [contratos, historial] = await Promise.all([
    documentosService.getByTrabajador(trabajador.id),
    asistenciaService.getHistorial({ q: trabajador.dni }),
  ]);
  const contrato = contratos[0] || null;
  const asistencias = historial
    .filter((record) => record.trabajadorId === trabajador.id)
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));

  const diasRegistrados = asistencias.length;
  const totalHoras = calcularHorasTrabajador(asistencias, trabajador.id);
  const puntuales = asistencias.filter((a) => a.horaEntrada && a.horaEntrada.slice(0, 5) <= '08:00').length;
  const puntualidad = diasRegistrados > 0 ? Math.round((puntuales / diasRegistrados) * 100) : 0;
  const tardanzas = asistencias.filter((a) => a.horaEntrada && a.horaEntrada.slice(0, 5) > '08:00').length;

  const wrapper = document.createElement('div');
  wrapper.innerHTML = renderExpedienteModal(trabajador, contrato, asistencias, {
    totalHoras,
    diasRegistrados,
    puntualidad,
    tardanzas,
  }, canManage(store.get().currentUser?.role, 'trabajadores'));
  document.body.appendChild(wrapper.firstElementChild);

  const modalEl = document.getElementById('expedienteModal');
  expedienteModalInstance = new bootstrap.Modal(modalEl);
  expedienteModalInstance.show();

  modalEl.addEventListener('hidden.bs.modal', () => {
    modalEl.remove();
    expedienteModalInstance = null;
  });

  const btnPrint = document.getElementById('btnImprimirExpediente');
  if (btnPrint) {
    btnPrint.addEventListener('click', () => {
      window.print();
    });
  }

  const btnDescargar = document.getElementById('btnDescargarPdfExpediente');
  if (btnDescargar) {
    btnDescargar.addEventListener('click', () => {
      const nombre = btnDescargar.dataset.nombre || 'contrato.pdf';
      toast(`Descargando documento: ${nombre}`, 'primary');
    });
  }

  const btnEditFromExp = modalEl.querySelector('.btnEditarDesdeExpediente');
  if (btnEditFromExp) {
    btnEditFromExp.addEventListener('click', () => {
      expedienteModalInstance.hide();
      openModal(true, trabajador);
    });
  }
}
