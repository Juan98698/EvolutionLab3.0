import { createClient } from '@supabase/supabase-js';
import { installSupabaseMock } from './supabaseMock';
import { observePasswordRecovery } from '../../src/lib/passwordRecovery';
const url = localStorage.getItem('e2e:nutrition-offline') === '1' ? location.origin : 'https://test.supabase.co';
export const supabase = createClient(url, 'test-anon-key');
installSupabaseMock(supabase);
supabase.auth.onAuthStateChange((event, session) => observePasswordRecovery(event, session?.user.id || null));
