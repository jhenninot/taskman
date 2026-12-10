<script setup>
defineProps({ stage: { type: Object, required: true }, steps: { type: Boolean, default: false } });
</script>

<template>
  <span class="stage-pill" :class="`stage-${stage.kind}`" :style="{ '--stage': stage.color }" :title="`Étape : ${stage.name}`">
    <i class="stage-dot" aria-hidden="true"></i>{{ stage.name }}
    <span v-if="steps" class="stage-steps" aria-hidden="true">
      <i v-for="n in stage.total" :key="n" :class="{ on: n <= stage.index + 1 }"></i>
    </span>
  </span>
</template>
