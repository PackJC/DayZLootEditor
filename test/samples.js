// The files the tests run on. They are always read or copied, never written to.
//
// To test your own server's file as well, point DAYZ_TYPES_XML at it (or at several files,
// separated by ";"). In PowerShell:  $env:DAYZ_TYPES_XML = "C:\path\to\types.xml"; npm test

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const EXAMPLE = fileURLToPath(new URL('../XML Examples/types.xml', import.meta.url));

/** Everything that tripped up version 1, plus some layouts nobody should write but might. */
export const TRICKY = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<!-- <type name="NotAnItem"><nominal>1</nominal></type> -->
<types version="2">

    <type name="ManyEntries" note="kept">
        <nominal>10</nominal>
        <lifetime>2700</lifetime> <!-- 45 minutes -->
        <restock>0</restock>
        <min>5</min>
        <quantmin>-1</quantmin>
        <quantmax>-1</quantmax>
        <cost>100</cost>
        <flags count_in_cargo="0" count_in_hoarder="0" count_in_map="1" count_in_player="0" crafted="0" deloot="0" extra="7"/>
        <category name="weapons"/>
        <tag name="shelves"/>
        <tag name="floor"/>
        <usage name="Military"/>
        <usage name="Police"/> <!-- police too -->
        <usage name="Town"/>
        <usage name="Village" weight="3"/>
        <usage name="Farm"/>
        <usage user="TownVillage"/>
        <value name="Tier1"/>
        <value name="Tier2"/>
        <value name="Tier3"/>
        <value name="Tier4"/>
    </type>
    <!-- Vehicles only have a lifetime -->
    <type name="OnlyLifetime">
        <lifetime>3</lifetime>
        <flags count_in_cargo="0" count_in_hoarder="0" count_in_map="1" count_in_player="0" crafted="0" deloot="0"/>
    </type>

    <type name="A &amp; B &quot;quoted&quot; &#233;"><nominal>1</nominal><min>0</min><category name='tools' /></type>
    <type name="SameName"><nominal>1</nominal></type>
    <type name="SameName"><nominal>2</nominal></type>
\t<type name="Tabs">
\t\t<nominal> 7 </nominal>
\t\t<min/>
\t\t<cost><![CDATA[100]]></cost>
\t\t<custom kind="mod"><usage name="NotThisOne"/></custom>
\t</type>
    <type name="Empty"/>
    <type name="Open">
    </type>
    <other>kept as well</other>
</types>
<!-- the end -->
`;

export const samples = [
  { name: 'the example in this repo', bytes: readFileSync(EXAMPLE) },
  { name: 'awkward items, LF', bytes: Buffer.from(TRICKY) },
  { name: 'awkward items, CRLF and BOM', bytes: Buffer.from(`\ufeff${TRICKY.replaceAll('\n', '\r\n')}`) },
  ...(process.env.DAYZ_TYPES_XML ?? '').split(';').filter(Boolean)
    .map((file) => ({ name: `your ${path.basename(file)}`, bytes: readFileSync(file) })),
];
