import type { HelpSection } from './components/HelpPopup'

/**
 * Flags the widget computes from config and live status. One per optional feature
 * that has help text. Compute these from the SAME checks the UI itself uses (in
 * widget.tsx render), so the guide never describes a control the widget is not
 * currently showing. See WIDGETHANDOFF Section 10.6.
 */
export interface HelpFeatures {
  /** A map widget is wired up (config.useMapWidgetIds[0]). */
  mapConnected: boolean
  /** Selecting records on the map is on (enableGeometrySelection !== false and a map is connected). */
  geometrySelection: boolean
  /** The address search box is shown (config.geocodeUrl is set). */
  addressSearch: boolean
  parcelSearch?: boolean
  /** The builder turned on the Mailing labels data action (config.enableDataAction === true). */
  dataAction?: boolean
  /** The Review list card is shown (config.enableReviewList !== false). */
  reviewList?: boolean
  /** Both Physical and Owner address types are offered (the Owner/Physical switch shows). */
  ownerAddresses: boolean
  /** An address layer is read from outside the map, so it can fail to load on its own. */
  outsideLayer?: boolean
  /** The app builder's own name for the ZIP sort (Postcode, for example); '' when it was not renamed. */
  zipLabel?: string
}

type T = (id: string, values?: Record<string, string>) => string

export function buildHelpSections (t: T, f: HelpFeatures): HelpSection[] {
  const when = (on: boolean, ...ids: string[]): string[] => (on ? ids.map((id: string) => t(id)) : [])

  const sections: HelpSection[] = [
    {
      key: 'start',
      icon: 'play',
      title: t('helpStartTitle'),
      ordered: true,
      body: [t('helpStart1'), t('helpStart2'), t('helpStart3')]
    }
  ]

  if (f.geometrySelection) {
    sections.push({
      key: 'select',
      icon: 'cursor-marquee',
      title: t('helpSelectTitle'),
      intro: t('helpSelectIntro'),
      body: [t('helpSelect1'), t('helpSelect2'), t('helpSelect3')]
    })
  }

  if (f.dataAction) {
    sections.push({
      key: 'data-action',
      icon: 'send',
      title: t('_action_mailingLabels_label'),
      body: [t('helpDataAction')]
    })
  }

  if (f.addressSearch) {
    sections.push({
      key: 'search',
      icon: 'search',
      title: t('helpSearchTitle'),
      body: [t('helpSearch1'), t('helpSearch2')]
    })
  }

  if (f.parcelSearch) {
    sections.push({
      key: 'parcel-search', icon: 'search', title: t('parcelSelectionTitle'),
      body: [t('helpParcelOwnerOnly'), t('helpParcelSelection1'), t('helpParcelSelection2'), t('helpParcelSelection3')]
    })
  }

  if (f.ownerAddresses) {
    sections.push({
      key: 'addresstype',
      icon: 'user',
      title: t('helpAddressTypeTitle'),
      body: [t('helpAddressType1'), t('helpAddressType2')]
    })
  }

  sections.push({
    key: 'format',
    icon: 'grid-unit',
    title: t('helpFormatTitle'),
    intro: t('helpFormatIntro'),
    // The guide names the sort exactly as the Sort list shows it (10.8 rule 2)
    body: [t('helpFormat1'), t('helpFormat2'), f.zipLabel ? t('helpFormat3Custom', { label: f.zipLabel }) : t('helpFormat3'), t('helpFormat4')]
  })

  if (f.reviewList) {
    sections.push({
      key: 'review',
      icon: 'list-check',
      title: t('helpReviewTitle'),
      body: [t('helpReview1'), t('helpReview2'), t('helpReview3')]
    })
  }

  sections.push({
    key: 'export',
    icon: 'download',
    title: t('helpExportTitle'),
    body: [t('helpExport1'), t('helpExport2'), t('helpExport3')]
  })

  sections.push({
    key: 'trouble',
    icon: 'exclamation-mark-triangle',
    title: t('helpTroubleTitle'),
    body: [
      ...when(f.mapConnected === false, 'helpTroubleNoMap'),
      t('helpTrouble1'),
      t('helpTrouble2'),
      ...when(f.addressSearch, 'helpTroubleSearch'),
      ...when(f.outsideLayer === true, 'helpTroubleLayer'),
      t('helpTroubleContact')
    ]
  })

  sections.push({
    key: 'tips',
    icon: 'lightbulb',
    title: t('helpTipsTitle'),
    body: [t('helpTips1'), t('helpTips2')]
  })

  return sections
}
