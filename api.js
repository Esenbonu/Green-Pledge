// All communication with the Supabase backend lives here.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_ANON_KEY, SITE_URL } from './config.js';

export const isConfigured =
  /^https?:\/\//.test(SUPABASE_URL) && !SUPABASE_ANON_KEY.startsWith('PASTE_');

export const supabase = isConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

const BUCKET = 'proofs';

function requireBackend() {
  if (!supabase) {
    throw new Error('The website is not connected to its database yet (see config.js).');
  }
}

function check({ data, error }) {
  if (error) throw error;
  return data;
}

// Turn technical errors into messages people can understand.
export function friendlyError(err) {
  const msg = (err && (err.message || err.error_description)) || String(err);
  if (/Invalid login credentials/i.test(msg)) return 'Wrong email or password.';
  if (/Email not confirmed/i.test(msg)) return 'Please confirm your email first (check your inbox and spam folder).';
  if (/User already registered/i.test(msg)) return 'An account with this email already exists. Try logging in.';
  if (/rate limit/i.test(msg)) return 'Too many attempts. Please wait a few minutes and try again.';
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'No connection to the server. Check your internet and try again.';
  if (/Password should be/i.test(msg)) return 'Password is too weak. Use at least 8 characters.';
  return msg;
}

// ---------------------------------------------------------------- auth

export async function getCurrentUser() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session ? data.session.user : null;
}

export function onAuthChange(callback) {
  if (!supabase) return;
  supabase.auth.onAuthStateChange((event, session) => callback(event, session));
}

export async function signUp(name, email, password) {
  requireBackend();
  const data = check(await supabase.auth.signUp({
    email,
    password,
    options: { data: { name }, emailRedirectTo: SITE_URL }
  }));
  // If email confirmation is switched on, there is no session until they click the link.
  return { needsConfirmation: !data.session };
}

export async function signIn(email, password) {
  requireBackend();
  return check(await supabase.auth.signInWithPassword({ email, password }));
}

export async function signOut() {
  if (!supabase) return;
  await supabase.auth.signOut();
}

export async function sendPasswordReset(email) {
  requireBackend();
  check(await supabase.auth.resetPasswordForEmail(email, { redirectTo: SITE_URL }));
}

export async function setNewPassword(password) {
  requireBackend();
  check(await supabase.auth.updateUser({ password }));
}

// ---------------------------------------------------------------- profile

export async function getMyProfile() {
  const user = await getCurrentUser();
  if (!user) return null;
  const profile = check(await supabase
    .from('profiles')
    .select('id, name, xp, is_admin, created_at')
    .eq('id', user.id)
    .maybeSingle());
  return profile ? { ...profile, email: user.email } : null;
}

export async function updateMyName(name) {
  const user = await getCurrentUser();
  check(await supabase.from('profiles').update({ name }).eq('id', user.id));
}

// ---------------------------------------------------------------- photos

// Shrink big phone photos so uploads are fast and storage stays small.
export async function compressImage(file, maxSize = 1280, quality = 0.8) {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size < file.size) return blob;
  } catch (e) {
    // Some formats (e.g. HEIC on Chrome) cannot be drawn; upload the original instead.
  }
  return file;
}

function extensionFor(blob) {
  const type = blob.type || '';
  if (type.includes('png')) return 'png';
  if (type.includes('webp')) return 'webp';
  if (type.includes('heic') || type.includes('heif')) return 'heic';
  return 'jpg';
}

export async function submitProof(file, challenge) {
  requireBackend();
  const user = await getCurrentUser();
  if (!user) throw new Error('Please log in first.');

  const blob = await compressImage(file);
  if (blob.size > 5 * 1024 * 1024) throw new Error('The photo is bigger than 5 MB. Please choose a smaller one.');

  const path = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extensionFor(blob)}`;
  check(await supabase.storage.from(BUCKET).upload(path, blob, {
    contentType: blob.type || 'image/jpeg',
    upsert: false
  }));

  const { error } = await supabase
    .from('submissions')
    .insert({ challenge, photo_path: path });
  if (error) {
    await supabase.storage.from(BUCKET).remove([path]); // don't leave orphan photos
    throw error;
  }
}

export async function listMySubmissions() {
  const user = await getCurrentUser();
  if (!user) return [];
  return check(await supabase
    .from('submissions')
    .select('id, challenge, status, xp_awarded, created_at, photo_path')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(50));
}

export async function photoUrls(paths) {
  if (!paths.length) return {};
  const data = check(await supabase.storage.from(BUCKET).createSignedUrls(paths, 60 * 60));
  const map = {};
  data.forEach(item => { if (item.signedUrl) map[item.path] = item.signedUrl; });
  return map;
}

// ---------------------------------------------------------------- saved challenges

export async function listSavedChallenges() {
  const user = await getCurrentUser();
  if (!user) return [];
  return check(await supabase
    .from('saved_challenges')
    .select('challenge, created_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: true }));
}

export async function saveChallenge(challenge) {
  requireBackend();
  const { error } = await supabase.from('saved_challenges').insert({ challenge });
  if (error && error.code === '23505') return false; // already saved
  if (error) throw error;
  return true;
}

export async function removeSavedChallenge(challenge) {
  const user = await getCurrentUser();
  check(await supabase.from('saved_challenges').delete()
    .eq('user_id', user.id).eq('challenge', challenge));
}

// ---------------------------------------------------------------- feedback & newsletter

export async function sendFeedback(message, name = null) {
  requireBackend();
  check(await supabase.from('feedback').insert({ message, name }));
}

export async function listMyFeedback() {
  const user = await getCurrentUser();
  if (!user) return [];
  return check(await supabase
    .from('feedback')
    .select('id, message, is_public, created_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false }));
}

export async function deleteFeedback(id) {
  check(await supabase.from('feedback').delete().eq('id', id));
}

export async function listPublicFeedback(limit = 12) {
  if (!supabase) return [];
  return check(await supabase
    .from('feedback')
    .select('id, name, message, created_at')
    .eq('is_public', true)
    .order('created_at', { ascending: false })
    .limit(limit));
}

export async function subscribe(email) {
  requireBackend();
  const { error } = await supabase.from('subscribers').insert({ email: email.toLowerCase() });
  if (error && error.code !== '23505') throw error; // 23505 = already subscribed, that's fine
}

// ---------------------------------------------------------------- public numbers

export async function getPublicStats() {
  if (!supabase) return null;
  return check(await supabase.rpc('public_stats'));
}

export async function getLeaderboard(limit = 5) {
  if (!supabase) return [];
  return check(await supabase
    .from('profiles')
    .select('name, xp')
    .gt('xp', 0)
    .order('xp', { ascending: false })
    .limit(limit));
}

// ---------------------------------------------------------------- rewards

export async function requestReward(reward, contact) {
  requireBackend();
  return check(await supabase.rpc('request_reward', { reward_name: reward, contact_info: contact }));
}

export async function listMyRewardRequests() {
  const user = await getCurrentUser();
  if (!user) return [];
  return check(await supabase
    .from('reward_requests')
    .select('id, reward, points, status, created_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false }));
}

// ---------------------------------------------------------------- admin

export const admin = {
  async submissions(status = 'pending') {
    let query = supabase
      .from('submissions')
      .select('id, challenge, status, xp_awarded, created_at, reviewed_at, photo_path, user_id, profiles(name)')
      .order('created_at', { ascending: status === 'pending' })
      .limit(100);
    if (status !== 'all') query = query.eq('status', status);
    return check(await query);
  },
  async review(id, approve, points) {
    check(await supabase.rpc('review_submission', { submission_id: id, approve, points }));
  },
  async feedback() {
    return check(await supabase
      .from('feedback')
      .select('id, name, message, is_public, created_at, profiles(name)')
      .order('created_at', { ascending: false })
      .limit(200));
  },
  async setFeedbackPublic(id, isPublic) {
    check(await supabase.from('feedback').update({ is_public: isPublic }).eq('id', id));
  },
  async deleteFeedback(id) {
    check(await supabase.from('feedback').delete().eq('id', id));
  },
  async subscribers() {
    return check(await supabase
      .from('subscribers')
      .select('email, created_at')
      .order('created_at', { ascending: false }));
  },
  async rewardRequests() {
    return check(await supabase
      .from('reward_requests')
      .select('id, reward, points, contact, status, created_at, profiles(name)')
      .order('created_at', { ascending: false })
      .limit(200));
  },
  async markRewardSent(id) {
    check(await supabase.from('reward_requests').update({ status: 'sent' }).eq('id', id));
  },
  async cancelReward(id) {
    check(await supabase.rpc('cancel_reward', { request_id: id }));
  },
  async collections() {
    return check(await supabase
      .from('collections')
      .select('id, collected_on, material, kg, note')
      .order('collected_on', { ascending: false })
      .limit(200));
  },
  async addCollection(row) {
    check(await supabase.from('collections').insert(row));
  },
  async deleteCollection(id) {
    check(await supabase.from('collections').delete().eq('id', id));
  },
  async members() {
    return check(await supabase
      .from('profiles')
      .select('id, name, xp, is_admin, created_at')
      .order('created_at', { ascending: false })
      .limit(500));
  }
};
