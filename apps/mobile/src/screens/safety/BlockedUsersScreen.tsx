import React from 'react';
import { View } from 'react-native';
import { Avatar, EmptyState, Gap, Label, Screen } from '../../ui/index.js';
import { Group, NavRow, formatDate, friendlyCode } from '../you/shared.js';
import { useSafety } from '../../safety/useSafety.js';
import { safetyCopy } from '../../safety/copy.js';
import { confirmUnblock } from '../../safety/actions.js';

/** Everyone this person has blocked, kept by AirLink ID rather than by name. */
export function BlockedUsersScreen(): React.JSX.Element {
  const safety = useSafety();
  const blocked = safety.blockedPeople();

  if (blocked.length === 0) {
    return (
      <Screen safeTop={false}>
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <EmptyState icon="blocked" title={safetyCopy.block.emptyTitle} body={safetyCopy.block.emptyBody} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen scroll safeTop={false}>
      <Gap size="md" />
      <Group>
        {blocked.map((person) => (
          <NavRow
            key={person.peerId}
            title={person.displayName}
            subtitle={friendlyCode(person.peerId)}
            {...(person.blockedAt ? { caption: safetyCopy.block.blockedOn(formatDate(person.blockedAt)) } : {})}
            left={<Avatar name={person.displayName} peerId={person.peerId} size={36} />}
            right={
              <Label variant="callout" tone="accent">
                {safetyCopy.block.unblock}
              </Label>
            }
            accessibilityHint={safetyCopy.block.unblockBody}
            onPress={() => confirmUnblock(safety, { peerId: person.peerId, name: person.displayName })}
          />
        ))}
      </Group>
      <Gap size="sm" />
      <Label variant="footnote" tone="tertiary">
        {safetyCopy.block.confirmBody}
      </Label>
    </Screen>
  );
}
