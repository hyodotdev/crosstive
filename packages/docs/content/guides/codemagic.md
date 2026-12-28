---
title: Publish updates with Codemagic
description: Let Codemagic make a signed update of your JavaScript and upload it to your host, from one button or from every push.
---

An [update](/modules/updates) brings new JavaScript to installed apps without a store
release. This page moves its two steps, the export and the upload, from your computer to
[Codemagic](https://codemagic.io), a build service for mobile apps. You start a build,
choose who gets the update, and the apps take it by themselves.

## Before you start

1. Set up [`Updates`](/modules/updates), and release the app with it in the store.
2. Have a host for the files. This page uses an Amazon S3 bucket that serves
   `updates.url`; see [the files on the host](/modules/updates#the-files-on-the-host) for
   what it has to do.
3. Commit the lockfile, and note the runtime of the app that is in the store. Run both
   commands at the commit you released:

   ```bash
   npx crosstive updates runtime ios
   npx crosstive updates runtime android
   ```

## Add the keys to Codemagic

[Add your repository](https://docs.codemagic.io/getting-started/adding-apps/) as an
application. On its **Environment variables** tab, add these to a group named
`crosstive_updates`, each with **Secret** on:

- **`$CROSSTIVE_UPDATES_KEY`**: all the text of `crosstive-updates.key`, with its `BEGIN`
  and `END` lines.
- **`$AWS_ACCESS_KEY_ID`** and **`$AWS_SECRET_ACCESS_KEY`**: the key of an AWS user that may
  do `s3:ListBucket` and `s3:PutObject` on the bucket.

Type the names without the `$`, and give that AWS user no other right. When
`crosstive.json` reads a value with `${env.NAME}`, add that variable too, with the value
your store build had.

## Add the workflow

Put this file in the root of the repository, with your bucket, its region, and the two
runtimes from above:

```yaml title="codemagic.yaml"
workflows:
  update:
    name: Publish an update
    instance_type: mac_mini_m2
    max_build_duration: 30
    inputs:
      channel:
        description: Who gets the update
        type: choice
        default: beta
        options:
          - beta
          - production
    environment:
      node: lts
      groups:
        - crosstive_updates
      vars:
        IOS_RUNTIME: "8c1f0a52be79d364"
        ANDROID_RUNTIME: "41d6e09b7ac25f88"
        BUCKET: "s3://updates.example.com"
        AWS_DEFAULT_REGION: "us-east-1"
    scripts:
      - name: Install the packages
        script: npm ci
      - name: Make the update
        script: |
          set -e
          MESSAGE="$(git log -1 --format=%s)"
          npx crosstive updates export ios --runtime "$IOS_RUNTIME" \
            --channel "${{ inputs.channel }}" --message "$MESSAGE"
          npx crosstive updates export android --runtime "$ANDROID_RUNTIME" \
            --channel "${{ inputs.channel }}" --message "$MESSAGE"
      - name: Upload the update
        script: |
          set -e
          mkdir -p build/updates/files # `--built-in` writes no files
          aws s3 sync build/updates/files "$BUCKET/files" --size-only \
            --cache-control "public, max-age=31536000, immutable"
          aws s3 sync build/updates "$BUCKET" --exclude "files/*" \
            --cache-control "no-cache"
    artifacts:
      - build/updates-source-maps/*.map
```

- **Keep the quotes around the runtimes.** YAML reads one such as `12345678901e2345` as a
  number, and the build then stops.
- **`--runtime` stops the build** when the native code is not the one in the store, so
  nobody waits for an update that no app would take.
- **`files/` goes up first**, so an app never reads of a file that is not there yet. No
  command deletes anything: apps may still need the files of earlier updates.
- **The message** is the first line of the last commit. The app has it in
  `Updates.running()?.update?.message`.
- **The source maps** are the build's artifacts, for your crash reports.

An app in a folder of the repository needs one more line in the workflow, such as
`working_directory: apps/mobile`. With another package manager, change `npm ci`.

## Publish

1. Push the commit.
2. In Codemagic, choose **Start new build**, the branch, and the workflow **Publish an
   update**.
3. Choose `beta`, and try it on a phone that [follows that channel](/modules/updates#channels).
4. Start it again on the same commit with `production`.

An app looks for the update when it opens, and runs it from the next start.

### Publish on every push

To give testers each push to `main`, add this to the workflow, beside `inputs`:

```yaml title="codemagic.yaml"
triggering:
  events:
    - push
  branch_patterns:
    - pattern: main
      include: true
```

Such a build takes the default of `channel`, so it goes to `beta`. Codemagic hears of a
push through a
[webhook](https://docs.codemagic.io/yaml-running-builds/starting-builds-automatically/).

## After a store release

New native code has a new runtime. Put the two new IDs into `codemagic.yaml` once that
version is in the store. Apps on the version before it get no more updates from this
workflow; to fix one of those, start a build on a branch made from its commit, where
`codemagic.yaml` still has its IDs.

## When an update is wrong

An update that crashes at the start is
[taken back by itself](/modules/updates#when-an-update-is-broken). For any other mistake,
revert the commit and start the workflow again. To go back to the JavaScript in the store
version, add `--built-in` to both `export` lines, start a build, and take it out again.

## Other hosts

Only the upload changes. Codemagic shows the commands for
[Google Cloud Storage](https://docs.codemagic.io/yaml-distributing/google-cloud-storage/),
and any tool that copies files will do. Keep the order, and the files that are there: a
host where each deployment replaces the whole site, such as Cloudflare Pages, loses those
of earlier updates.

## Codemagic Patch

[Codemagic Patch](https://docs.codemagic.io/ota-updates/patch/) and the older CodePush are
Codemagic's own update services. They have their own package for the app and their own
server, and do not take the files of `crosstive updates export`. Do not put one of them
into an app that has `@crosstive/updates`: both would choose which JavaScript starts.

## Troubleshooting

- **"crosstive-updates.key is not here"**: `$CROSSTIVE_UPDATES_KEY` is not in the group
  `crosstive_updates`, or the workflow does not name that group.
- **"does not hold the private key"**: copy the whole file again, with its first and last
  line.
- **"The private key does not belong to `updates.publicKey`"**: it is the key of another
  app.
- **"The app's native code for ios is now …"**: native code changed since the store
  release. Release the app first, or start the build on the released native code.
- **"needs the environment variable"**: `crosstive.json` reads one that the group lacks.
- **"AccessDenied" from `aws`**: the AWS user lacks `s3:ListBucket` on the bucket or
  `s3:PutObject` on what is in it.

When the build passes and no app updates, compare `Updates.running()?.runtime` in the app
with the name of the `.json` file on the host, and look at the channel in its path.
