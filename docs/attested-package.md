# Attested Better Judge packages

The 0.1.0 release starts after Better Judge development is complete. The draft
infrastructure can be merged while 0.0.7 is still used for development.

Before enabling release publication, land the packager from #10, retire its
tag-triggered publish path, and protect main and changes to
`.github/workflows/publish-verified.yml` and its release scripts with required
reviews. Restrict package write access to the release operators. In repository
Actions variables set `ATTESTED_RELEASE_ENABLED=true` only after these controls
are in place. The workflow accepts only the canonical repository and main.

Use the packager's version command for the version-only 0.1.0 commit. Take the
first parent of that release commit as `source_sha`; the workflow checks the
relationship and permits only workspace version changes and the corresponding
lockfile version records. Run **Publish verified Better Judge** on main with the
full source SHA. The default runs the build and verifies the packed archive
without signing or publishing. The explicit publish input enables the separate
job with attestation and package write permissions. The archive is verified,
attested, and published under `next`. After publication the job fetches the
archive with a fresh npm cache and compares both registry SHA-512 and bytes.

The provenance uses the release commit for `--source-digest` and
`--signer-digest`. GitHub's attestation covers the tarball and a standard
GNU `SHA256SUMS` containing one line for `better-judge.tgz` in the same
statement. A public verifier can reconstruct that small file from the published
SHA-256 and verify the attestation (including the tarball digest in the verified
statement) without registry credentials. GitHub Packages is required only to
fetch the original package.

After release, record the release commit and its first parent alongside the HLN
dependency upgrade and frozen lockfile. To verify a downloaded file against its
lockfile integrity and the release commit, use a GitHub CLI with the attestation
flags below. Authenticated API lookups may use a GitHub token with public
repository access. npm credentials are separate.

```sh
bash .github/scripts/verify-release-archive.sh ./better-judge.tgz SHA512_SRI RELEASE_SHA
```

Local policy tests use a fake CLI and assert rejection of altered bytes and a
foreign workflow. A real attestation, package download, and clean-machine public
verification can be exercised once 0.1.0 has been published.
