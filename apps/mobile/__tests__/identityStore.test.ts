import * as Keychain from 'react-native-keychain';
import { createAndStoreIdentity, loadIdentity } from '../src/data/identityStore';

/**
 * iOS can bring AirLink back while the phone is locked. A key stored by an older
 * build cannot be read then, so it is stored again, once, the first time it can.
 */
test('an identity from an older build is kept, and made readable on a locked phone', async () => {
  const identity = await createAndStoreIdentity(1);
  const set = Keychain.setGenericPassword as jest.Mock;
  const [account, secret, options] = set.mock.calls[0];
  const old = JSON.parse(secret);
  delete old.background;
  await Keychain.setGenericPassword(account, JSON.stringify(old), { service: options.service });
  set.mockClear();

  expect((await loadIdentity())?.peerId).toBe(identity.peerId);
  expect(set).toHaveBeenCalledTimes(1);
  expect(set.mock.calls[0][2].accessible).toBe(Keychain.ACCESSIBLE.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY);

  expect((await loadIdentity())?.peerId).toBe(identity.peerId);
  expect(set).toHaveBeenCalledTimes(1);
});
