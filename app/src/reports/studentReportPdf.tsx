import {
  Document,
  Font,
  Page,
  StyleSheet,
  Text,
  View,
  pdf,
} from '@react-pdf/renderer'
import type { CandidateMarkResult, ConceptualWeakness } from '../types/wizard'
import dejaVuSansBoldUrl from '../../public/fonts/DejaVuSans-Bold.ttf?url'
import dejaVuSansUrl from '../../public/fonts/DejaVuSans.ttf?url'
import {
  formatReportTimestamp,
  plainReportText,
} from './reportText'

export { sanitizeFilename } from './reportText'

export type ReportFontFamily = 'DejaVu' | 'Helvetica'

function resolveFontSrc(bundledUrl: string, filename: string): string {
  if (import.meta.env.MODE === 'test') {
    return new URL(`../../public/fonts/${filename}`, import.meta.url).pathname
  }
  return bundledUrl
}

Font.register({
  family: 'DejaVu',
  fonts: [
    {
      src: resolveFontSrc(dejaVuSansUrl, 'DejaVuSans.ttf'),
      fontWeight: 'normal',
    },
    {
      src: resolveFontSrc(dejaVuSansBoldUrl, 'DejaVuSans-Bold.ttf'),
      fontWeight: 'bold',
    },
  ],
})

function createStyles(fontFamily: ReportFontFamily) {
  return StyleSheet.create({
    page: {
      paddingTop: 36,
      paddingBottom: 48,
      paddingHorizontal: 40,
      fontSize: 10.5,
      fontFamily,
      lineHeight: 1.5,
      color: '#0f172a',
    },
    header: {
      marginBottom: 18,
      paddingBottom: 12,
      borderBottomWidth: 2,
      borderBottomColor: '#2563eb',
    },
    title: {
      fontSize: 20,
      fontFamily,
      fontWeight: 'bold',
      color: '#1e3a8a',
      marginBottom: 4,
    },
    subtitle: {
      fontSize: 9,
      color: '#64748b',
    },
    summaryCard: {
      backgroundColor: '#f8fafc',
      borderWidth: 1,
      borderColor: '#e2e8f0',
      borderRadius: 6,
      padding: 12,
      marginBottom: 16,
    },
    summaryRow: {
      flexDirection: 'row',
      marginBottom: 4,
    },
    summaryLabel: {
      width: 110,
      fontFamily,
      fontWeight: 'bold',
      color: '#334155',
    },
    summaryValue: {
      flex: 1,
      color: '#0f172a',
    },
    scoreHighlight: {
      fontSize: 13,
      fontFamily,
      fontWeight: 'bold',
      color: '#2563eb',
    },
    sectionHeading: {
      fontSize: 12,
      fontFamily,
      fontWeight: 'bold',
      marginBottom: 10,
      color: '#1e293b',
    },
    questionCard: {
      marginBottom: 12,
      padding: 12,
      borderWidth: 1,
      borderColor: '#e2e8f0',
      borderRadius: 6,
      backgroundColor: '#ffffff',
    },
    questionHeader: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      marginBottom: 8,
      paddingBottom: 6,
      borderBottomWidth: 1,
      borderBottomColor: '#f1f5f9',
    },
    questionTitle: {
      fontFamily,
      fontWeight: 'bold',
      fontSize: 11,
      color: '#1e293b',
      flex: 1,
      paddingRight: 8,
    },
    marksBadge: {
      fontFamily,
      fontWeight: 'bold',
      fontSize: 10,
      color: '#1d4ed8',
      backgroundColor: '#eff6ff',
      paddingVertical: 3,
      paddingHorizontal: 8,
      borderRadius: 4,
    },
    blockLabel: {
      fontFamily,
      fontWeight: 'bold',
      fontSize: 9.5,
      color: '#475569',
      marginTop: 6,
      marginBottom: 3,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
    },
    bodyText: {
      fontSize: 10.5,
      color: '#1e293b',
    },
    mutedText: {
      fontSize: 10,
      color: '#64748b',
    },
    weaknessCard: {
      marginTop: 4,
      marginBottom: 6,
      paddingLeft: 8,
      borderLeftWidth: 2,
      borderLeftColor: '#f59e0b',
    },
    weaknessTitle: {
      fontFamily,
      fontWeight: 'bold',
      fontSize: 10,
      color: '#92400e',
      marginBottom: 2,
    },
    footer: {
      position: 'absolute',
      bottom: 20,
      left: 40,
      right: 40,
      borderTopWidth: 1,
      borderTopColor: '#e2e8f0',
      paddingTop: 6,
      flexDirection: 'row',
      justifyContent: 'space-between',
    },
    footerText: {
      fontSize: 8,
      color: '#94a3b8',
    },
  })
}

interface ReportProps {
  result: CandidateMarkResult
  testName: string
  fontFamily?: ReportFontFamily
}

function WeaknessBlock({
  weaknesses,
  styles,
}: {
  weaknesses: ConceptualWeakness[]
  styles: ReturnType<typeof createStyles>
}) {
  if (weaknesses.length === 0) {
    return (
      <Text style={styles.mutedText}>No conceptual weaknesses identified.</Text>
    )
  }

  return (
    <View>
      {weaknesses.map((weakness, index) => (
        <View key={`${weakness.area}-${index}`} style={styles.weaknessCard} wrap={false}>
          <Text style={styles.weaknessTitle}>
            {plainReportText(weakness.area)} ({weakness.severity})
          </Text>
          <Text style={styles.bodyText}>{plainReportText(weakness.description)}</Text>
          {weakness.evidence ? (
            <Text style={styles.mutedText}>
              Evidence: {plainReportText(weakness.evidence)}
            </Text>
          ) : null}
          {weakness.remediation ? (
            <Text style={styles.mutedText}>
              Remediation: {plainReportText(weakness.remediation)}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  )
}

function ReportFooter({
  studentName,
  styles,
}: {
  studentName: string
  styles: ReturnType<typeof createStyles>
}) {
  return (
    <View style={styles.footer} fixed>
      <Text style={styles.footerText}>AI Math Corrector</Text>
      <Text style={styles.footerText}>{plainReportText(studentName)}</Text>
      <Text
        style={styles.footerText}
        render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
      />
    </View>
  )
}

export function StudentReportDocument({
  result,
  testName,
  fontFamily = 'DejaVu',
}: ReportProps) {
  const styles = createStyles(fontFamily)
  const generatedAt = formatReportTimestamp()
  const percent =
    result.totalPossible > 0
      ? ((result.totalAwarded / result.totalPossible) * 100).toFixed(1)
      : '0.0'

  return (
    <Document>
      <Page size="A4" style={styles.page} wrap>
        <View style={styles.header}>
          <Text style={styles.title}>Student Marking Report</Text>
          <Text style={styles.subtitle}>Generated {generatedAt}</Text>
        </View>

        <View style={styles.summaryCard}>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Student</Text>
            <Text style={styles.summaryValue}>{plainReportText(result.candidateName)}</Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Test</Text>
            <Text style={styles.summaryValue}>{plainReportText(testName)}</Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Total marks</Text>
            <Text style={[styles.summaryValue, styles.scoreHighlight]}>
              {result.totalAwarded.toFixed(1)} / {result.totalPossible.toFixed(1)} ({percent}%)
            </Text>
          </View>
        </View>

        <Text style={styles.sectionHeading}>Question-wise feedback</Text>

        {result.items.map((item) => (
          <View key={item.index} style={styles.questionCard} wrap={false}>
            <View style={styles.questionHeader}>
              <Text style={styles.questionTitle}>
                Question {plainReportText(item.questionNumber)}
              </Text>
              <Text style={styles.marksBadge}>
                {item.marking.awardedMarks}/{item.marking.totalMarks} marks
              </Text>
            </View>

            <Text style={styles.blockLabel}>Conceptual weaknesses</Text>
            <WeaknessBlock
              weaknesses={item.marking.conceptualWeaknesses}
              styles={styles}
            />

            <Text style={styles.blockLabel}>Improvement focus</Text>
            <Text style={styles.bodyText}>
              {plainReportText(item.marking.improvementFocus) ||
                'No specific improvement focus provided.'}
            </Text>
          </View>
        ))}

        <ReportFooter studentName={result.candidateName} styles={styles} />
      </Page>
    </Document>
  )
}

async function renderReportBlob(
  result: CandidateMarkResult,
  testName: string,
  fontFamily: ReportFontFamily,
): Promise<Blob> {
  return pdf(
    <StudentReportDocument
      result={result}
      testName={testName}
      fontFamily={fontFamily}
    />,
  ).toBlob()
}

export async function generateStudentReportPdf(
  result: CandidateMarkResult,
  testName: string,
): Promise<Blob> {
  try {
    return await renderReportBlob(result, testName, 'DejaVu')
  } catch (error) {
    console.warn('DejaVu PDF render failed, falling back to Helvetica:', error)
    try {
      return await renderReportBlob(result, testName, 'Helvetica')
    } catch (fallbackError) {
      const message =
        fallbackError instanceof Error ? fallbackError.message : 'Unknown PDF error'
      throw new Error(`PDF generation failed: ${message}`)
    }
  }
}
