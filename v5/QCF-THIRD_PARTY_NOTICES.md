# Third-party notices and scope

The root MIT license covers original project code/documentation by **ahmedabdalharith**. It does not relicense external text, images, fonts, glyph datasets, coordinates or databases. There is no blanket “Quran is free, therefore every digital asset is free” assumption.

| Data family | Terms | Notice / treatment |
|---|---|---|
| Supplied colored Tajweed scans | `LicenseRef-ArchiveUploader-SharePermission` | The [source item](https://archive.org/details/z_20240806xx) explicitly invites reposting its uploads. The uploader's statement is preserved below. The original publisher is not identified in the downloaded files; this is not asserted to be CC0/MIT or a verified publisher license. |
| Tanzil Uthmani/simple-clean text | CC-BY-3.0 plus source terms requiring verbatim preservation and attribution | [Official terms](https://tanzil.net/docs/text_license); full notice in [licenses/Tanzil.txt](licenses/Tanzil.txt). Text-bearing JSON embeds the notice; SQLite contains it in `dataset_info`. Link back to [Tanzil](https://tanzil.net) in consuming applications. |
| Tanzil metadata | `cc-by` as stated in the source XML header | Copyright statement and version retained in the pinned original. Do not silently upgrade this unspecified metadata version to a different license. |
| Bodoor word-coordinate JSON | MIT | Full [MIT notice](licenses/Quran-coordinate-MIT.txt). This scope excludes its external images and glyph database, as its README states. |
| Quranpedia polygons and JSON | CC0-1.0 | Full [CC0 text](licenses/quran-svg-CC0.txt) and [publisher/source notice](licenses/quran-svg-NOTICE.md). CC0 covers their polygon/metadata contribution, not the publisher's artwork. |
| QuranHub marker CSV and transformed native marker points | GPL-3.0 repository license | Full [GPL text](licenses/QuranHub-GPL-3.0.txt). Pinned source URL and transformation code are supplied. This notice does not grant rights in unrelated publisher artwork. |
| QuranHub utilities studied | MIT | Full [MIT notice](licenses/quran-images-utils-MIT.txt). No wholesale repository copy is published. |
| QCF font files and original glyph database | Publisher-owned fonts; original database has no separate confirmed grant in the studied sources | Downloaded into the excluded local cache. No raw fonts or upstream database are committed. Font name tables state “King Fahad Complex, All rights reserved.” |
| QCF-derived page artwork | Publisher digital-use terms described in Quranpedia's notice | The [source notice](licenses/quran-svg-NOTICE.md) describes permission for digital/software/web use and restrictions around commercial printed mushafs. Those terms remain with the page artwork; MIT does not replace them. The original publisher remains the rights holder. |
| zonetecde raw layout and its copied mirrors | No license grant found (`NOASSERTION`) | Not redistributed. Pinned downloader, source paths and checksums support local reproduction. Source data cannot acquire MIT merely by appearing in another MIT repository. |
| Audio | No recordings/timestamps imported | Future records must carry source URL, actual license, checksum and recording identity. |

## Supplied-image sharing statement

The Internet Archive item description includes:

> وانشروا كل ما رفعناه لكم في كل مكان باسمكم الكريم

This statement is attributed to the uploader of [z_20240806xx](https://archive.org/details/z_20240806xx). The source lock preserves each original JPEG's download location and hash. The repository documents this explicit uploader permission; it does not represent that the underlying edition's complete chain of rights has been independently verified.

## Separation of materials

* **Original project work:** tools, schema definitions, validation, consumer examples and documentation, under the root MIT license.
* **Raw third-party inputs:** immutable downloads under `.cache/sources/`, excluded from Git. This includes fonts, source databases, source layouts and audit samples.
* **Permitted native coordinate data:** normalized while retaining raw fields, source license and coordinate identity; scoped MIT, CC0 or GPL terms as above.
* **Generated data:** reproducibly generated image conversions, measured geometry, text collections, mappings and SQLite. Source terms travel with each record through `source_file` and `sources.lock.json`; generated files are not automatically all MIT.

Technical validation is not a legal opinion or publisher certification. A distributor should retain these notices and assess the actual source terms for its intended use, particularly publisher artwork and physical printing.
