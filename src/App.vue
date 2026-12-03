<script setup>
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import {
  isUsingFirebase,
  loginStudent,
  logoutStudent,
  observeAuth,
  registerStudent,
  subscribeEvents,
  subscribeMyVotes,
  voteForEvent,
} from './services/appService'

const user = ref(null)
const events = ref([])
const myVotes = ref({})
const loading = ref(true)
const authMode = ref('login')
const authBusy = ref(false)
const voteBusy = ref('')
const authError = ref('')
const search = ref('')
const filter = ref('all')
const toast = ref('')
const form = reactive({ name: '', email: '', password: '' })
let stopAuth = () => {}
let stopEvents = () => {}
let stopVotes = () => {}
let toastTimer

const filteredEvents = computed(() => events.value.filter((event) => {
  const text = `${event.title || ''} ${event.description || ''} ${event.category || ''}`.toLowerCase()
  const matchesSearch = text.includes(search.value.trim().toLowerCase())
  const matchesFilter = filter.value === 'all' || (filter.value === 'free' ? event.isFree : !event.isFree)
  return matchesSearch && matchesFilter
}))
const totalVotes = computed(() => events.value.reduce((sum, event) => sum + Number(event.yesVotes || 0) + Number(event.noVotes || 0), 0))
const upcomingCount = computed(() => events.value.filter((event) => new Date(event.date) >= new Date()).length)

watch(() => `${user.value?.uid || ''}|${events.value.map((event) => event.id).join(',')}`, () => {
  stopVotes()
  if (!user.value || !events.value.length) { myVotes.value = {}; return }
  stopVotes = subscribeMyVotes(user.value.uid, events.value, (votes) => { myVotes.value = votes })
}, { immediate: true })

onMounted(() => {
  stopAuth = observeAuth((account) => { user.value = account })
  stopEvents = subscribeEvents((items) => { events.value = items; loading.value = false }, (error) => {
    loading.value = false
    notify(firebaseMessage(error))
  })
})
onUnmounted(() => { stopAuth(); stopEvents(); stopVotes(); clearTimeout(toastTimer) })

function firebaseMessage(error) {
  const code = error?.code || ''
  const map = {
    'auth/email-already-in-use': 'Cette adresse e-mail est déjà associée à un compte.',
    'auth/invalid-credential': 'Adresse e-mail ou mot de passe incorrect.',
    'auth/invalid-email': 'Saisis une adresse e-mail valide.',
    'auth/weak-password': 'Choisis un mot de passe d’au moins 6 caractères.',
    'auth/network-request-failed': 'Connexion indisponible. Vérifie ton accès Internet.',
    'permission-denied': 'Accès refusé par les règles Firestore. Vérifie leur déploiement.',
  }
  return map[code] || error?.message || 'Une erreur est survenue. Réessaie.'
}

function notify(message) {
  toast.value = message
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toast.value = '' }, 3600)
}

async function submitAuth() {
  authError.value = ''
  authBusy.value = true
  try {
    if (authMode.value === 'register') {
      if (form.name.trim().length < 2) throw new Error('Saisis ton nom complet.')
      if (form.password.length < 6) throw new Error('Le mot de passe doit contenir au moins 6 caractères.')
      user.value = await registerStudent(form)
      notify('Bienvenue sur CampusPulse !')
    } else {
      user.value = await loginStudent(form)
      notify('Content de te revoir !')
    }
  } catch (error) {
    authError.value = firebaseMessage(error)
  } finally { authBusy.value = false }
}

async function signOut() {
  await logoutStudent()
  user.value = null
  form.password = ''
  notify('Tu es déconnecté.')
}

async function castVote(event, choice) {
  if (!user.value || myVotes.value[event.id]) return
  voteBusy.value = event.id
  try {
    await voteForEvent({ eventId: event.id, uid: user.value.uid, vote: choice })
    myVotes.value = { ...myVotes.value, [event.id]: choice }
    notify(choice === 'yes' ? 'Ton vote « Oui » a été enregistré.' : 'Ton vote « Non » a été enregistré.')
  } catch (error) { notify(firebaseMessage(error)) }
  finally { voteBusy.value = '' }
}

function formatDate(value) {
  if (!value) return 'Date à confirmer'
  const date = value?.toDate ? value.toDate() : new Date(value)
  if (Number.isNaN(date.getTime())) return 'Date à confirmer'
  return new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(date)
}
function yesPercent(event) {
  const yes = Number(event.yesVotes || 0), no = Number(event.noVotes || 0)
  return yes + no ? Math.round(yes / (yes + no) * 100) : 0
}
</script>

<template>
  <div class="app-frame">
    <template v-if="!user">
      <main class="auth-layout">
        <section class="auth-story">
          <div class="brand-lockup"><img class="university-logo" src="/um6p-logo.png" alt="Logo UM6P" /><span class="brand-mark">CP</span><span>Campus<span>Pulse</span></span></div>
          <div class="story-content">
            <div class="eyebrow"><span class="pulse-dot"></span> LA VIE DU CAMPUS, EN DIRECT</div>
            <h1>Ton campus.<br /><em>Tes choix.</em></h1>
            <p>Découvre les prochains événements et fais entendre ta voix. Un vote peut tout changer.</p>
            <div class="story-proof">
              <div class="avatar-stack"><span>🎓</span><span>✨</span><span>🙌</span><b>+</b></div>
              <span>La communauté étudiante décide ensemble.</span>
            </div>
          </div>
          <div class="story-footer">Pensé pour les étudiants, fait pour se retrouver.</div>
          <span class="orb orb-one"></span><span class="orb orb-two"></span>
        </section>
        <section class="auth-panel">
          <div class="auth-card">
            <div class="mobile-brand brand-lockup"><img class="university-logo" src="/um6p-logo.png" alt="Logo UM6P" /><span class="brand-mark">CP</span><span>Campus<span>Pulse</span></span></div>
            <div class="auth-kicker">ESPACE ÉTUDIANT</div>
            <h2>{{ authMode === 'login' ? 'Ravi de te revoir' : 'Rejoins le mouvement' }}</h2>
            <p class="auth-lead">{{ authMode === 'login' ? 'Connecte-toi pour retrouver les événements du campus.' : 'Crée ton compte étudiant et participe aux décisions.' }}</p>
            <div class="auth-switch" role="tablist" aria-label="Connexion ou inscription">
              <button :class="{ selected: authMode === 'login' }" @click="authMode = 'login'; authError = ''">Connexion</button>
              <button :class="{ selected: authMode === 'register' }" @click="authMode = 'register'; authError = ''">Inscription</button>
            </div>
            <form class="auth-form" @submit.prevent="submitAuth">
              <label v-if="authMode === 'register'">Nom complet<input v-model="form.name" autocomplete="name" placeholder="Ex. Salma El Amrani" required /></label>
              <label>Adresse e-mail universitaire
                <div class="input-wrap"><span class="input-icon">✉</span><input v-model="form.email" type="email" autocomplete="email" placeholder="nom@universite.ma" required /></div>
              </label>
              <label>Mot de passe
                <div class="input-wrap"><span class="input-icon">⌑</span><input v-model="form.password" type="password" :autocomplete="authMode === 'login' ? 'current-password' : 'new-password'" placeholder="6 caractères minimum" minlength="6" required /></div>
              </label>
              <p v-if="authError" class="form-error" role="alert">{{ authError }}</p>
              <button class="button button-primary auth-submit" :disabled="authBusy">{{ authBusy ? 'Un instant…' : authMode === 'login' ? 'Se connecter' : 'Créer mon compte' }} <span>→</span></button>
            </form>
            <div class="privacy-note"><span>◈</span> Tes données restent privées et sécurisées.</div>
            <div v-if="!isUsingFirebase()" class="demo-note"><span class="demo-dot"></span> Mode démo locale · configure Firebase pour activer le service en ligne.</div>
          </div>
          <p class="auth-bottom">En continuant, tu acceptes de participer avec respect et bienveillance.</p>
        </section>
      </main>
    </template>

    <template v-else>
      <header class="topbar">
        <a class="brand-lockup" href="#top" aria-label="CampusPulse accueil"><img class="university-logo" src="/um6p-logo.png" alt="Logo UM6P" /><span class="brand-mark">CP</span><span>Campus<span>Pulse</span></span></a>
        <nav class="top-nav"><a href="#events" class="nav-active">Événements</a><a href="#how-it-works">Comment ça marche</a></nav>
        <div class="account-menu"><span class="account-avatar">{{ (user.displayName || user.email || 'E').slice(0, 1).toUpperCase() }}</span><span class="account-name">{{ user.displayName || user.email }}</span><button class="logout-button" @click="signOut">Déconnexion</button></div>
      </header>
      <main id="top" class="dashboard">
        <section class="hero-banner">
          <div class="hero-copy"><div class="eyebrow light"><span class="pulse-dot"></span> TA COMMUNAUTÉ, TON IMPACT</div><h1>Les idées prennent vie<br />quand on <em>vote ensemble.</em></h1><p>Choisis les événements qui feront vibrer ton campus.</p><a href="#events" class="button button-yellow">Découvrir les événements <span>↓</span></a></div>
          <div class="hero-art" aria-hidden="true"><div class="hero-ring ring-a"></div><div class="hero-ring ring-b"></div><div class="hero-star">✳</div><div class="hero-ticket"><span>TON CAMPUS</span><b>TON<br />PROCHAIN<br />SOUVENIR</b><small>À toi de choisir</small></div><span class="spark spark-a">✦</span><span class="spark spark-b">✧</span></div>
          <div class="hero-footnote">01 / PARTICIPE À LA VIE ÉTUDIANTE</div>
        </section>
        <section class="stats-row" aria-label="Chiffres du campus">
          <div class="stat-card"><span class="stat-icon">▦</span><div><strong>{{ events.length }}</strong><span>événements proposés</span></div></div>
          <div class="stat-card"><span class="stat-icon mint">◉</span><div><strong>{{ totalVotes }}</strong><span>votes de la communauté</span></div></div>
          <div class="stat-card"><span class="stat-icon gold">✦</span><div><strong>{{ upcomingCount }}</strong><span>rendez-vous à venir</span></div></div>
          <div class="live-label"><span class="pulse-dot"></span> MISE À JOUR EN DIRECT</div>
        </section>
        <section id="events" class="events-section">
          <div class="section-heading"><div><div class="eyebrow">FAIS ENTENDRE TA VOIX</div><h2>À l’affiche du campus<span class="heading-period">.</span></h2><p>Vote pour les événements auxquels tu aimerais participer.</p></div><div class="event-count"><strong>{{ filteredEvents.length.toString().padStart(2, '0') }}</strong><span>ÉVÉNEMENTS</span></div></div>
          <div class="toolbar"><div class="filter-tabs" aria-label="Filtrer les événements"><button :class="{ active: filter === 'all' }" @click="filter = 'all'">Tout voir</button><button :class="{ active: filter === 'free' }" @click="filter = 'free'">Gratuits</button><button :class="{ active: filter === 'paid' }" @click="filter = 'paid'">Payants</button></div><label class="search-box"><span>⌕</span><input v-model="search" type="search" placeholder="Chercher un événement" /></label></div>
          <div v-if="loading" class="loading-state"><span class="loader"></span><p>On prépare le campus…</p></div>
          <div v-else-if="!filteredEvents.length" class="empty-state"><div>✦</div><h3>Aucun événement trouvé</h3><p>Essaie un autre filtre ou reviens bientôt, de nouvelles idées arrivent.</p></div>
          <div v-else class="event-grid">
            <article v-for="(event, index) in filteredEvents" :key="event.id" class="event-card" :class="`event-card-${index % 4}`">
              <div class="event-visual"><span class="event-category">{{ event.category || 'Campus' }}</span><span class="event-emoji">{{ event.emoji || '✦' }}</span><span class="visual-number">{{ (index + 1).toString().padStart(2, '0') }}</span><span class="visual-orbit orbit-one"></span><span class="visual-orbit orbit-two"></span></div>
              <div class="event-content"><div class="event-date"><span>◷</span>{{ formatDate(event.date) }}</div><h3>{{ event.title }}</h3><p class="event-description">{{ event.description }}</p>
                <div class="event-meta"><span class="price-tag" :class="{ free: event.isFree }">{{ event.isFree ? 'Gratuit' : `${event.price ?? 0} DH` }}</span><span class="vote-count">{{ Number(event.yesVotes || 0) + Number(event.noVotes || 0) }} votes</span></div>
                <div class="vote-bar" aria-label="Pourcentage de votes oui"><span :style="{ width: `${yesPercent(event)}%` }"></span></div>
                <div class="vote-labels"><span><b>{{ yesPercent(event) }}%</b> intéressés</span><span>{{ event.yesVotes || 0 }} oui · {{ event.noVotes || 0 }} non</span></div>
                <div v-if="!myVotes[event.id]" class="vote-actions"><button class="button vote-yes" :disabled="voteBusy === event.id" @click="castVote(event, 'yes')"><span>✓</span> Oui, partant·e</button><button class="button vote-no" :disabled="voteBusy === event.id" @click="castVote(event, 'no')"><span>×</span> Pas cette fois</button></div>
                <div v-else class="already-voted"><span>✓</span> Ton vote « {{ myVotes[event.id] === 'yes' ? 'Oui' : 'Non' }} » est enregistré</div>
              </div>
            </article>
          </div>
        </section>
        <section id="how-it-works" class="how-section"><div class="eyebrow">SIMPLE COMME BONJOUR</div><h2>Le campus se construit <em>ensemble.</em></h2><div class="steps"><div><b>01</b><span class="step-icon">⌕</span><h3>Découvre</h3><p>Parcours les idées et les rendez-vous proposés.</p></div><div><b>02</b><span class="step-icon">✓</span><h3>Donne ton avis</h3><p>Un vote par événement, ta voix compte vraiment.</p></div><div><b>03</b><span class="step-icon">✦</span><h3>Retrouve-toi</h3><p>Les résultats évoluent en direct avec la communauté.</p></div></div></section>
      </main>
      <footer class="footer"><a class="brand-lockup" href="#top"><img class="university-logo" src="/um6p-logo.png" alt="Logo UM6P" /><span class="brand-mark">CP</span><span>Campus<span>Pulse</span></span></a><span>La vie étudiante, au rythme de tes idées.</span><span>© {{ new Date().getFullYear() }} CampusPulse</span></footer>
    </template>
    <Transition name="toast"><div v-if="toast" class="toast-message" role="status"><span>✦</span>{{ toast }}</div></Transition>
  </div>
</template>
