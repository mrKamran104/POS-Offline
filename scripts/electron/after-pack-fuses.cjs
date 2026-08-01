/**
 * electron-builder afterPack: flip Electron fuses (electron-builder 25.1.x
 * does not accept root `electronFuses` in package.json schema).
 *
 * https://github.com/electron/fuses
 */
const path = require('path');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

exports.default = async function afterPackFuses(context) {
  const { appOutDir, electronPlatformName, arch, packager } = context;
  const productFilename = packager.appInfo.productFilename;

  const ext =
    {
      darwin: '.app',
      mas: '.app',
      win32: '.exe',
      linux: '',
    }[electronPlatformName] ?? '';

  const electronBinaryPath = path.join(appOutDir, `${productFilename}${ext}`);

  console.log(`[fuses] Flipping Electron fuses on ${electronBinaryPath}`);

  await flipFuses(electronBinaryPath, {
    version: FuseVersion.V1,
    // Apple Silicon: re-sign ad-hoc after binary rewrite when not code-signing.
    resetAdHocDarwinSignature:
      electronPlatformName === 'darwin' && String(arch) === 'arm64',
    [FuseV1Options.RunAsNode]: false, // keep OFF — backend uses utilityProcess.fork, not ELECTRON_RUN_AS_NODE
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    // Keep false for compatibility on unsigned mac builds (true can break launch).
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
  });

  console.log('[fuses] OK');
};
