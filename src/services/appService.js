import { allowedEmailDomain, auth, db, firebaseReady } from '../firebase'
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth'
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore'

const DEMO_EVENTS_KEY = 'campuspulse.demo.events.v1'
const DEMO_USERS_KEY = 'campuspulse.demo.users.v1'
const DEMO_SESSION_KEY = 'campuspulse.demo.session.v1'
const DEMO_VOTES_KEY = 'campuspulse.demo.votes.v1'

const starterEvents = [
  { id: 'concert-campus-2026', title: 'Concert de fin de semestre', description: 'Une soirée musicale pour célébrer la fin des cours avec les artistes du campus.', date: '2026-12-18T18:30:00.000Z', category: 'Culture', emoji: '🎸', isFree: false, price: 80, yesVotes: 24, noVotes: 5 },
  { id: 'journee-verte-2027', title: 'Journée campus vert', description: 'Ateliers, plantation et petites actions pour rendre notre campus plus agréable.', date: '2027-01-12T09:00:00.000Z', category: 'Campus', emoji: '🌱', isFree: true, price: 0, yesVotes: 41, noVotes: 2 },
  { id: 'tournoi-futsal-2027', title: 'Tournoi de futsal inter-filières', description: 'Forme ton équipe et viens encourager les filières dans une ambiance conviviale.', date: '2027-01-20T14:00:00.000Z', category: 'Sport', emoji: '⚽', isFree: true, price: 0, yesVotes: 18, noVotes: 7 },
  { id: 'hackathon-ideas-2027', title: 'Hackathon — Des idées aux prototypes', description: 'Une journée pour imaginer et construire des solutions avec des étudiants de toutes les filières.', date: '2027-02-03T08:30:00.000Z', category: 'Innovation', emoji: '💡', isFree: false, price: 30, yesVotes: 32, noVotes: 4 },
]

function readJson(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback }
}

function ensureDemoEvents() {
  if (!localStorage.getItem(DEMO_EVENTS_KEY)) localStorage.setItem(DEMO_EVENTS_KEY, JSON.stringify(starterEvents))
  return readJson(DEMO_EVENTS_KEY, starterEvents)
}

function assertAllowedDomain(email) {
  if (allowedEmailDomain && !email.toLowerCase().endsWith(`@${allowedEmailDomain}`)) {
    throw new Error(`Utilise ton adresse universitaire se terminant par @${allowedEmailDomain}.`)
  }
}

async function hashPassword(password, salt) {
  const bytes = new TextEncoder().encode(`${salt}:${password}`)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((part) => part.toString(16).padStart(2, '0')).join('')
}

export function observeAuth(callback) {
  if (firebaseReady) return onAuthStateChanged(auth, callback)
  callback(readJson(DEMO_SESSION_KEY, null))
  return () => {}
}

export async function registerStudent({ name, email, password }) {
  const normalized = email.trim().toLowerCase()
  assertAllowedDomain(normalized)
  if (firebaseReady) {
    const credential = await createUserWithEmailAndPassword(auth, normalized, password)
    await updateProfile(credential.user, { displayName: name.trim() })
    return { uid: credential.user.uid, email: credential.user.email, displayName: name.trim() }
  }
  const users = readJson(DEMO_USERS_KEY, [])
  if (users.some((item) => item.email === normalized)) throw new Error('Un compte existe déjà avec cette adresse.')
  const salt = crypto.randomUUID()
  const user = { uid: crypto.randomUUID(), email: normalized, displayName: name.trim(), salt, passwordHash: await hashPassword(password, salt) }
  localStorage.setItem(DEMO_USERS_KEY, JSON.stringify([...users, user]))
  localStorage.setItem(DEMO_SESSION_KEY, JSON.stringify({ uid: user.uid, email: user.email, displayName: user.displayName }))
  return { uid: user.uid, email: user.email, displayName: user.displayName }
}

export async function loginStudent({ email, password }) {
  const normalized = email.trim().toLowerCase()
  assertAllowedDomain(normalized)
  if (firebaseReady) {
    const credential = await signInWithEmailAndPassword(auth, normalized, password)
    return { uid: credential.user.uid, email: credential.user.email, displayName: credential.user.displayName || normalized.split('@')[0] }
  }
  const user = readJson(DEMO_USERS_KEY, []).find((item) => item.email === normalized)
  if (!user || user.passwordHash !== await hashPassword(password, user.salt)) throw new Error('Adresse e-mail ou mot de passe incorrect.')
  const session = { uid: user.uid, email: user.email, displayName: user.displayName }
  localStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(session))
  return session
}

export async function logoutStudent() {
  if (firebaseReady) return signOut(auth)
  localStorage.removeItem(DEMO_SESSION_KEY)
}

export function subscribeEvents(callback, onError) {
  if (firebaseReady) {
    const eventsQuery = query(collection(db, 'events'), orderBy('date', 'asc'))
    return onSnapshot(eventsQuery, (snapshot) => {
      callback(snapshot.docs.map((item) => ({ id: item.id, ...item.data() })))
    }, onError)
  }
  callback(ensureDemoEvents())
  const refresh = (event) => { if (!event || event.key === DEMO_EVENTS_KEY || event.type === 'campuspulse-events') callback(ensureDemoEvents()) }
  window.addEventListener('storage', refresh)
  window.addEventListener('campuspulse-events', refresh)
  return () => { window.removeEventListener('storage', refresh); window.removeEventListener('campuspulse-events', refresh) }
}

export function subscribeMyVotes(uid, events, callback) {
  if (!uid) { callback({}); return () => {} }
  if (!firebaseReady) {
    const readVotes = () => {
      const all = readJson(DEMO_VOTES_KEY, {})
      callback(Object.fromEntries(events.flatMap((event) => all[`${uid}:${event.id}`] ? [[event.id, all[`${uid}:${event.id}`].vote]] : [])))
    }
    readVotes()
    const refresh = (event) => { if (!event || event.key === DEMO_VOTES_KEY) readVotes() }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }
  const votes = {}
  const unsubscribers = events.map((event) => onSnapshot(doc(db, 'events', event.id, 'votes', uid), (snapshot) => {
    if (snapshot.exists()) votes[event.id] = snapshot.data().vote
    else delete votes[event.id]
    callback({ ...votes })
  }, () => callback({ ...votes })))
  if (events.length === 0) callback({})
  return () => unsubscribers.forEach((unsubscribe) => unsubscribe())
}

export async function voteForEvent({ eventId, uid, vote }) {
  if (!['yes', 'no'].includes(vote)) throw new Error('Choix de vote invalide.')
  if (!firebaseReady) {
    const events = ensureDemoEvents()
    const event = events.find((item) => item.id === eventId)
    if (!event) throw new Error('Cet événement n’existe plus.')
    const key = `${uid}:${eventId}`
    const votes = readJson(DEMO_VOTES_KEY, {})
    if (votes[key]) throw new Error('Tu as déjà voté pour cet événement.')
    votes[key] = { eventId, userId: uid, vote, createdAt: new Date().toISOString() }
    event[vote === 'yes' ? 'yesVotes' : 'noVotes'] += 1
    localStorage.setItem(DEMO_VOTES_KEY, JSON.stringify(votes))
    localStorage.setItem(DEMO_EVENTS_KEY, JSON.stringify(events))
    window.dispatchEvent(new Event('campuspulse-events'))
    return
  }
  const eventRef = doc(db, 'events', eventId)
  const voteRef = doc(db, 'events', eventId, 'votes', uid)
  await runTransaction(db, async (transaction) => {
    const [eventSnapshot, voteSnapshot] = await Promise.all([transaction.get(eventRef), transaction.get(voteRef)])
    if (!eventSnapshot.exists()) throw new Error('Cet événement n’existe plus.')
    if (voteSnapshot.exists()) throw new Error('Tu as déjà voté pour cet événement.')
    const counter = vote === 'yes' ? 'yesVotes' : 'noVotes'
    transaction.update(eventRef, { [counter]: Number(eventSnapshot.data()[counter] || 0) + 1, updatedAt: serverTimestamp() })
    transaction.set(voteRef, { eventId, userId: uid, vote, createdAt: serverTimestamp() })
  })
}

export async function refreshMyVote(uid, eventId) {
  if (!firebaseReady) {
    const vote = readJson(DEMO_VOTES_KEY, {})[`${uid}:${eventId}`]
    return vote?.vote || null
  }
  const snapshot = await getDoc(doc(db, 'events', eventId, 'votes', uid))
  return snapshot.exists() ? snapshot.data().vote : null
}

export const isUsingFirebase = () => firebaseReady
