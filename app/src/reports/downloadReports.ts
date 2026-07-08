import JSZip from 'jszip'
import type { CandidateMarkResult } from '../types/wizard'
import { formatReportDate, sanitizeFilename } from './reportText'

const REVOKE_OBJECT_URL_DELAY_MS = 1000

export function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_OBJECT_URL_DELAY_MS)
}

async function loadPdfGenerator() {
  const { generateStudentReportPdf } = await import('./studentReportPdf')
  return generateStudentReportPdf
}

export async function downloadStudentReport(
  result: CandidateMarkResult,
  testName: string,
): Promise<void> {
  const generateStudentReportPdf = await loadPdfGenerator()
  const blob = await generateStudentReportPdf(result, testName)
  const filename = `${sanitizeFilename(result.candidateName)}-report.pdf`
  triggerDownload(blob, filename)
}

export async function downloadAllStudentReports(
  results: CandidateMarkResult[],
  testName: string,
): Promise<void> {
  if (results.length === 0) return

  const generateStudentReportPdf = await loadPdfGenerator()
  const zip = new JSZip()
  const usedNames = new Set<string>()

  for (const result of results) {
    const blob = await generateStudentReportPdf(result, testName)
    const base = sanitizeFilename(result.candidateName)
    let filename = `${base}-report.pdf`
    let counter = 2
    while (usedNames.has(filename)) {
      filename = `${base}-${counter}-report.pdf`
      counter += 1
    }
    usedNames.add(filename)
    zip.file(filename, blob)
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' })
  const zipName = `reports-${sanitizeFilename(testName)}-${formatReportDate()}.zip`
  triggerDownload(zipBlob, zipName)
}
