const { supabase } = require('../../config/supabase');

const requiredFor = role => role === 'creator'
  ? ['profile', 'creator_profile', 'verification']
  : ['profile', 'brand_profile'];

const hasValue = value => typeof value === 'string' ? value.trim().length > 0 : value !== null && value !== undefined;

const completionFor = (role, account, profile) => {
  const checks = role === 'creator'
    ? {
        profile: hasValue(account?.name),
        creator_profile: ['username', 'bio', 'niche', 'location', 'website', 'goals'].every(field => hasValue(profile?.[field])),
        verification: account?.verification_status === 'verified' && account?.is_verified === true
      }
    : {
        profile: hasValue(account?.name),
        brand_profile: ['company_name', 'industry', 'location', 'description', 'objectives', 'budget'].every(field => hasValue(profile?.[field]))
      };
  return { checks, isOnboarded: requiredFor(role).every(step => checks[step]) };
};

/** Recomputes onboarding from persisted profile values; never trusts client flags. */
async function syncOnboarding(userId, role, client = supabase) {
  const [{ data: account, error: accountError }, { data: profile, error: profileError }] = await Promise.all([
    client.from('profiles').select('name,is_verified,verification_status').eq('id', userId).single(),
    client.from(role === 'creator' ? 'creator_profiles' : 'brand_profiles').select('*').eq('user_id', userId).maybeSingle()
  ]);
  if (accountError) throw accountError;
  if (profileError) throw profileError;

  const { checks, isOnboarded } = completionFor(role, account, profile);
  const steps = requiredFor(role);
  for (const step of steps) {
    const { error } = await client.from('onboarding_steps').upsert({
      user_id: userId,
      step_key: step,
      completed_at: checks[step] ? new Date().toISOString() : null,
      metadata: { source: 'profile_sync' }
    }, { onConflict: 'user_id,step_key' });
    if (error) throw error;
  }
  const { error: updateError } = await client.from('profiles').update({ is_onboarded: isOnboarded }).eq('id', userId);
  if (updateError) throw updateError;
  return { checks, isOnboarded };
}

module.exports = { requiredFor, completionFor, syncOnboarding };
