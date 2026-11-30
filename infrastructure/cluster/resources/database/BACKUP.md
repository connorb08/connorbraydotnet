# PostgreSQL backups and disaster recovery

```
CNPG instance ──barman-cloud plugin sidecar──▶ postgresql-backup-gateway (rclone serve s3, ClusterIP :9000)
                                                   │  --vfs-cache-mode off: PUT returns only after the upload finishes
                                                   ▼
                                          rclone crypt (client-side encryption)
                                                   ▼
                                          SFTP ─▶ rsync.net:<postgresqlBackupPath>
```

- **WAL** is archived continuously (CNPG forces a segment switch every 5 min, so RPO ≤ ~5 min).
- **Base backups** run daily at 03:00 UTC (`ScheduledBackup/postgresql-daily`), plus once immediately after creation.
- **Retention**: 30 days on the barman side, layered under rsync.net's ZFS snapshots.
- **No VolumeSnapshots**: `local-path` has no CSI snapshot support, so all backups are object-store backups. At 8 Gi a full base backup takes seconds.

Code: [backup.ts](backup.ts) (gateway, ObjectStore, ScheduledBackup) and [cluster.ts](cluster.ts) (plugin and recovery values).

## Configuration (`cluster` stack)

| Key                                  | Required | Default       | Notes                                                 |
| ------------------------------------ | -------- | ------------- | ----------------------------------------------------- |
| `postgresqlBackupHost`               | yes      |               | e.g. `zh1234.rsync.net`. Setting it turns backups on. |
| `postgresqlBackupUser`               | yes      |               | rsync.net account                                     |
| `postgresqlBackupKnownHosts`         | yes      |               | Pinned host key (`ssh-keyscan` output)                |
| `postgresqlBackupEncryptionPassword` | yes      |               | secret; rclone crypt key                              |
| `postgresqlBackupEncryptionSalt`     | yes      |               | secret; rclone crypt salt                             |
| `postgresqlBackupSshPrivateKey`      | no       | generated     | secret; dedicated passphrase-less OpenSSH key         |
| `postgresqlBackupPath`               | no       | `cnpg`        | Relative to the rsync.net home dir, no leading slash  |
| `postgresqlBackupServerName`         | no       | `postgresql`  | Archive name this cluster writes to                   |
| `postgresqlBackupRetention`          | no       | `30d`         |                                                       |
| `postgresqlBackupSchedule`           | no       | `0 0 3 * * *` | Six fields; the first is seconds                      |
| `postgresqlRecoverySource`           | no       |               | Set only to bootstrap from a backup (see below)       |
| `postgresqlRecoveryTargetTime`       | no       |               | PITR target, e.g. `2026-11-30T12:00:00Z`              |

> **The encryption password and salt are the only way to read the backups.** They live in
> `Pulumi.dev.yaml` (KMS-encrypted). Also keep a copy in your password manager. If you lose
> them, every backup is unreadable.

## First-time setup

```sh
cd infrastructure/cluster

# 1. Pin the host key. Compare the fingerprint with the one rsync.net publishes for your host.
ssh-keyscan -t ed25519 zh1234.rsync.net | tee /dev/stderr | ssh-keygen -lf -
pulumi config set postgresqlBackupKnownHosts "$(ssh-keyscan -t ed25519 zh1234.rsync.net 2>/dev/null)"

pulumi config set postgresqlBackupHost zh1234.rsync.net
pulumi config set postgresqlBackupUser zh1234
pulumi config set --secret postgresqlBackupEncryptionPassword "$(openssl rand -base64 36 | tr -d '\n')"
pulumi config set --secret postgresqlBackupEncryptionSalt "$(openssl rand -base64 36 | tr -d '\n')"
pulumi config get postgresqlBackupEncryptionPassword   # copy both into your password manager now
pulumi config get postgresqlBackupEncryptionSalt

# 2. SSH key. Either:
#    a) Use your own dedicated key (already in rsync.net's authorized_keys). It must have no
#       passphrase, because rclone can't read encrypted OpenSSH keys. The value is read from stdin:
pulumi config set --secret postgresqlBackupSshPrivateKey < ~/.ssh/rsyncnet_backup
#    b) Or let Pulumi generate one. Create just the key first, then authorize it.
#       (Until the key is authorized, the gateway's init container fails and the full `up` stalls.)
pulumi up \
  --target "$(pulumi stack --show-urns | grep -o 'urn:[^ ]*PrivateKey::postgresql-backup-ssh')"
pulumi stack output postgresqlBackupSshPublicKey ||
  pulumi stack export | jq -r '.deployment.resources[] | select(.urn|endswith("::postgresql-backup-ssh")) | .outputs.publicKeyOpenssh'
echo '<public key>' | ssh zh1234@zh1234.rsync.net 'dd of=.ssh/authorized_keys oflag=append conv=notrunc'

# 3. Deploy. Adding the plugin restarts the single PostgreSQL instance (expect a short outage).
pulumi up
```

On rsync.net, make sure ZFS snapshots are enabled (e.g. 7 daily and 4 weekly). The cluster holds
credentials that can delete files over SFTP. It cannot delete rsync.net snapshots, so the
snapshots are your protection against a compromised or misbehaving cluster.

### Verify

```sh
kubectl -n postgresql logs deploy/postgresql-backup-gateway -c render-config  # connectivity check
kubectl -n postgresql get cluster postgresql \
  -o jsonpath='{range .status.conditions[*]}{.type}={.status} {.message}{"\n"}{end}'
# Expect ContinuousArchiving=True
kubectl -n postgresql get backups                  # phase: completed
kubectl -n postgresql get objectstore postgresql-backups -o yaml   # status.serverRecoveryWindow
```

## Disaster recovery

The restored cluster **must archive under a new server name**. Barman refuses to write into a
non-empty archive, and reusing the name would mix two timelines. Each rebuild therefore moves
the name forward: `postgresql` → `postgresql-2` → `postgresql-3` …

### What you need

- AWS access (Pulumi state bucket and KMS key), which also decrypts `Pulumi.dev.yaml`
- The git repository
- The rsync.net account. The SSH key lives in Pulumi config or state and stays authorized.

### Total cluster loss (or a PITR rollback)

```sh
cd infrastructure/cluster

# 0. Rebuild the node and Kubernetes (Talos, kubes stack) as usual.

# 1. Point bootstrap at the old archive and pick a fresh archive name.
OLD=$(pulumi config get postgresqlBackupServerName 2>/dev/null || echo postgresql)
pulumi config set postgresqlRecoverySource "$OLD"
pulumi config set postgresqlBackupServerName postgresql-2       # anything not used before
pulumi config set postgresqlRecoveryTargetTime 2026-11-30T12:00:00Z   # optional; omit for latest

# 2a. Total loss: drop the vanished resources from state.
pulumi refresh --yes
# 2b. Cluster still running (PITR after bad data): CNPG only applies bootstrap at creation,
#     so remove the old cluster and its volume first.
kubectl -n postgresql delete cluster postgresql
kubectl -n postgresql delete pvc -l cnpg.io/cluster=postgresql   # local-path is Retain: also delete the PV
pulumi refresh --yes

# 3. Recreate. CNPG restores the latest base backup before the target, then replays WAL.
pulumi up
kubectl -n postgresql get cluster postgresql -w      # wait for "Cluster in healthy state"
```

After the restore:

1. Check the apps (authentik, netbird, vikunja). Role passwords are re-applied from the
   Pulumi-managed secrets, so the apps reconnect without changes.
2. Confirm a new base backup lands under the new server name: `kubectl -n postgresql get backups`.
3. Leave `postgresqlRecoverySource` and `postgresqlRecoveryTargetTime` set. They are inert once
   the cluster exists. Next time, update them as in step 1.

### Emergency path without Pulumi

If you only have `kubectl` (the gateway, the secrets and the barman-cloud plugin must still
exist), use this:

```yaml
apiVersion: postgresql.cnpg.io/v1
kind: Cluster
metadata:
  name: postgresql
  namespace: postgresql
spec:
  instances: 1
  imageName: ghcr.io/cloudnative-pg/postgresql:18
  storage: { size: 8Gi, storageClass: local-path }
  bootstrap:
    recovery:
      source: origin
      recoveryTarget:
        targetTime: "2026-11-30T12:00:00Z" # optional
  externalClusters:
    - name: origin
      plugin:
        name: barman-cloud.cloudnative-pg.io
        parameters: { barmanObjectName: postgresql-backups, serverName: postgresql }
  plugins:
    - name: barman-cloud.cloudnative-pg.io
      isWALArchiver: true
      parameters: { barmanObjectName: postgresql-backups, serverName: postgresql-2 }
```

### Reading the backups without Kubernetes

```ini
# rclone.conf. Paste the passwords through `rclone obscure`.
[rsyncnet]
type = sftp
host = zh1234.rsync.net
user = zh1234
key_file = ~/.ssh/rsyncnet_backup

[backup]
type = crypt
remote = rsyncnet:cnpg
filename_encryption = standard
directory_name_encryption = true
password = <rclone obscure "$PASSWORD">
password2 = <rclone obscure "$SALT">
```

`rclone lsd backup:postgresql/` lists the server names. `rclone copy backup:postgresql/<server> ./restore`
gives you a plain barman layout that `barman-cloud-restore` can read, or you can restore it by
hand (base tarball plus WAL).

## Restore drill (do this quarterly)

Run the 'Total cluster loss' steps against a throwaway Talos VM (or kind cluster) using a copy of
the stack (`pulumi stack init drill --copy-config-from dev`). Point the drill's
`postgresqlBackupServerName` at a drill-only name so it never writes into production's archive.
A backup you have never restored is untested.

## Known limits and follow-ups

- `rclone serve s3` is not a full S3 implementation (no versioning, metadata kept only in memory).
  barman only needs basic PUT, GET, LIST, DELETE and multipart. After upgrading rclone or the
  plugin, check that `ContinuousArchiving` stays `True`.
- The gateway must stay at one replica, because multipart upload state is held in memory.
- Traffic from the sidecar to the gateway is plain HTTP inside the cluster. The data is already
  encrypted by crypt, and the credentials are random and in-cluster only.
- To do: enable `cluster.monitoring` and alert on `cnpg_pg_stat_archiver_failed_count` and on
  the age of the last successful backup.
- Optional: a nightly `pg_dump` per database as a version-independent logical copy.
