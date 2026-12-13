import { useState } from 'react';
import { Alert } from 'react-native';

import type { HomeData } from '../../services/home';
import { useApp } from '../../state/app';
import { formatAgo } from '../../ui/format';
import { Body, Button, Card, Field, Heading, Pill, Row, Sheet, Small } from '../../ui/kit';

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Sign in with an emailed code, see sync status, sign out, or delete the account. */
export function AccountSheet({ visible, home, onClose }: { visible: boolean; home: HomeData; onClose: () => void }) {
  const { requestCode, confirmCode, signOut, deleteAccount, syncNow } = useApp();
  const account = home.account;
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /** Runs one action with a busy label and shows its error instead of throwing. */
  const run = async (label: string, action: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const sendCode = () =>
    run('send', async () => {
      await requestCode(email);
      setStep('code');
      setCode('');
      setNotice(`We sent a 6-digit code to ${email.trim()}. It can take a minute.`);
    });

  const verify = () =>
    run('verify', async () => {
      const result = await confirmCode(email, code);
      if (!result.ok) {
        setError('This phone is already linked to a different account. Sign in with the email you used before.');
        return;
      }
      setStep('email');
      setCode('');
      if (result.outcome.status === 'failed') {
        setNotice(`Signed in. The first sync did not finish (${result.outcome.message}); it will try again.`);
      }
    });

  const confirmSignOut = () =>
    Alert.alert('Sign out?', 'This phone keeps all its data and stops syncing. You can sign back in any time.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', onPress: () => void run('signout', signOut) },
    ]);

  const confirmDelete = () =>
    Alert.alert(
      'Delete your account?',
      'This permanently deletes your account and everything stored for it online: usage history, focus sessions, coins, purchases, and cosmetics. It also clears them from this phone. Your other phones are signed out the next time they connect. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete everything', style: 'destructive', onPress: () => void run('delete', deleteAccount) },
      ],
    );

  const close = () => {
    setError(null);
    setNotice(null);
    setStep('email');
    onClose();
  };

  return (
    <Sheet visible={visible} title="Account" onClose={close}>
      {account.signedIn ? (
        <>
          <Card>
            <Heading>Signed in</Heading>
            <Body>{account.email}</Body>
            <Row style={{ flexWrap: 'wrap' }}>
              <Pill
                label={account.lastError ? 'Last sync failed' : 'Syncing'}
                tone={account.lastError ? 'warn' : 'good'}
              />
              {account.pending > 0 ? <Pill label={`${account.pending} waiting to upload`} tone="dim" /> : null}
            </Row>
            <Small>
              {account.lastSyncAt ? `Last synced ${formatAgo(home.now, account.lastSyncAt)}.` : 'Not synced yet.'}
            </Small>
            {account.lastError ? <Body dim>{account.lastError}</Body> : null}
            <Button
              label="Sync now"
              tone="secondary"
              loading={busy === 'sync'}
              onPress={() => void run('sync', syncNow)}
            />
          </Card>
          <Card>
            <Heading>What is synced</Heading>
            <Body dim>
              Which tracked app was in front and when, your focus sessions, coins, purchases, cosmetics, saved routines,
              and your brain’s name. Never messages, feed content, or what you do inside an app. Your iPhone shows your
              Android phone’s brain from this; it never tracks anything itself.
            </Body>
          </Card>
          <Button label="Sign out" tone="ghost" loading={busy === 'signout'} onPress={confirmSignOut} />
          <Button label="Delete account" tone="danger" loading={busy === 'delete'} onPress={confirmDelete} />
        </>
      ) : (
        <>
          <Card>
            <Heading>{step === 'email' ? 'Back up and sync' : 'Enter your code'}</Heading>
            {step === 'email' ? (
              <>
                <Body dim>
                  An account backs up your progress and lets your iPhone show your Android phone’s brain. It is
                  optional: everything works without it. We email you a code; there is no password.
                </Body>
                <Field
                  label="Email"
                  value={email}
                  onChangeText={setEmail}
                  placeholder="you@example.com"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                />
                <Button
                  label="Send code"
                  loading={busy === 'send'}
                  disabled={!email.includes('@')}
                  onPress={sendCode}
                />
              </>
            ) : (
              <>
                <Field
                  label="6-digit code"
                  value={code}
                  onChangeText={(text) => setCode(text.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  maxLength={6}
                />
                <Button label="Sign in" loading={busy === 'verify'} disabled={code.length !== 6} onPress={verify} />
                <Row>
                  <Button label="Back" tone="ghost" onPress={() => setStep('email')} style={{ flex: 1 }} />
                  <Button
                    label="Send a new code"
                    tone="ghost"
                    loading={busy === 'send'}
                    onPress={sendCode}
                    style={{ flex: 1 }}
                  />
                </Row>
              </>
            )}
          </Card>
        </>
      )}
      {notice ? <Body dim>{notice}</Body> : null}
      {error ? (
        <Card tone="bad">
          <Body accessibilityLiveRegion="polite">{error}</Body>
        </Card>
      ) : null}
    </Sheet>
  );
}
