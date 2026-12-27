import test from 'node:test';
import assert from 'node:assert/strict';
import {releaseFileName,validPackageHeader,compareVersions} from './release-manager.mjs';

test('portable ZIP releases use a stable Windows portable filename',()=>{
  assert.equal(releaseFileName('0.8.2','zip'),'WYRIX-0.8.2-Windows-Portable.zip');
  assert.equal(releaseFileName('0.8.2','exe'),'WYRIX-0.8.2.exe');
});

test('only matching package signatures are accepted',()=>{
  const zip=new Uint8Array([0x50,0x4b,0x03,0x04,0x00]);
  const exe=new Uint8Array([0x4d,0x5a,0x00,0x00]);
  assert.equal(validPackageHeader('WYRIX-0.8.2-Windows-Portable.zip',zip),true);
  assert.equal(validPackageHeader('WYRIX-0.8.2.exe',exe),true);
  assert.equal(validPackageHeader('WYRIX-0.8.2.exe',zip),false);
  assert.equal(validPackageHeader('WYRIX-0.8.2-Windows-Portable.zip',exe),false);
  assert.equal(validPackageHeader('WYRIX-0.8.2-Windows-Portable.zip',new Uint8Array([0x50,0x4b])),false);
});

test('release versions must be newer than the legacy installer',()=>{
  assert.equal(compareVersions('0.8.2','0.7.1'),1);
  assert.equal(compareVersions('0.7.1','0.7.1'),0);
  assert.equal(compareVersions('0.8.2','invalid'),null);
  assert.throws(()=>releaseFileName('../0.8.2','zip'));
  assert.throws(()=>releaseFileName('0.8.2','msi'));
});
