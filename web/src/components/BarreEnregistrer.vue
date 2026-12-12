<script setup>
defineProps({ visible: Boolean, occupe: Boolean })
defineEmits(['annuler'])
</script>

<template>
  <div class="barre" :class="{ visible }">
    <span>Modifications non enregistrées</span>
    <button type="button" class="btn" @click="$emit('annuler')">Annuler</button>
    <button type="submit" class="btn primaire" :disabled="occupe">Enregistrer <span class="touche">⌘S</span></button>
  </div>
</template>

<style scoped>
.barre { position: sticky; bottom: 0; margin-top: 16px; display: flex; gap: 8px; align-items: center; justify-content: flex-end; background: var(--panel); border: 1px solid var(--line); border-radius: var(--radius); padding: 10px 14px; box-shadow: 0 -4px 16px rgba(0, 0, 0, 0.06); opacity: 0; pointer-events: none; transform: translateY(8px); transition: 0.15s; z-index: 5; }
.barre.visible { opacity: 1; pointer-events: auto; transform: none; }
.barre span:first-child { margin-right: auto; color: var(--muted); }
.touche { font-size: 11px; opacity: 0.75; margin-left: 4px; }
</style>
