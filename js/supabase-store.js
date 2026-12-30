import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export async function open() {
  await new Promise((done, fail) => {
    const s = Object.assign(document.createElement('script'), { src: 'vendor/supabase-2.120.0.js', onload: done, onerror: () => fail(new Error('Could not load the login library.')) });
    document.head.append(s);
  });
  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  const get = async request => {
    const { data, error } = await request;
    if (error) throw error;
    return data;
  };
  const uid = async () => (await db.auth.getSession()).data.session?.user.id;

  return {
    demo: false,
    async session() {
      const { data: { session } } = await db.auth.getSession();
      return session && { id: session.user.id, email: session.user.email, access: await get(db.rpc('my_access')) };
    },
    async sendCode(email) {
      const { error } = await db.auth.signInWithOtp({ email });
      if (!error) return;
      if (error.status === 429) throw new Error('Too many codes requested. Wait a minute, then try again.');
      // Say nothing about who is invited: the screen reads the same either way.
      if (error.status === 403 || /not_invited/.test(error.message)) return;
      throw error;
    },
    async verify(email, token) {
      const { error } = await db.auth.verifyOtp({ email, token, type: 'email' });
      if (error) throw new Error('That code is wrong or has expired. Check it, or ask for a new one.');
    },
    signOut: () => db.auth.signOut({ scope: 'local' }),
    profile: async () => get(db.from('members').select('*').eq('id', await uid()).maybeSingle()),
    async saveProfile(p) { await get(db.from('members').upsert({ ...p, id: await uid() })); },
    async skills() {
      const all = [];
      for (let from = 0; ; from += 500) {
        const page = await get(db.from('skills')
          .select('id,title,details,created_at,member:members!inner(id,name,area,neighborhood,chat_app,chat_link)')
          .order('created_at', { ascending: false }).order('id').range(from, from + 499));
        all.push(...page);
        if (page.length < 500) return all;
      }
    },
    async saveSkill({ id, title, details }) {
      await get(id ? db.from('skills').update({ title, details }).eq('id', id) : db.from('skills').insert({ title, details }));
    },
    async deleteSkill(id) { await get(db.from('skills').delete().eq('id', id)); },
    people: () => get(db.rpc('people')),
    async invite(email, note) {
      const { error } = await db.from('invites').insert({ email, note });
      if (error?.code === '23505') throw new Error('That address is already invited.');
      if (error) throw error;
    },
    async uninvite(email) { await get(db.from('invites').delete().eq('email', email)); },
  };
}
