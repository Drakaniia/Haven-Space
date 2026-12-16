import { REPORT_REASONS } from '../messages';
import { Button } from '../../../shared/ui/Button';
import { Field, SelectInput, TextArea } from '../../../shared/ui/Field';
import { Modal } from '../../../shared/ui/Modal';

export function MessageThreadReportModal({
  reportOpen,
  setReportOpen,
  reportReason,
  setReportReason,
  reportDetails,
  setReportDetails,
  report,
}: {
  reportOpen: boolean;
  setReportOpen: (open: boolean) => void;
  reportReason: string;
  setReportReason: (reason: string) => void;
  reportDetails: string;
  setReportDetails: (details: string) => void;
  report: { isPending: boolean; mutate: () => void };
}) {
  return (
    <Modal open={reportOpen} title="Report conversation" onClose={() => setReportOpen(false)}>
      <div className="flex flex-col gap-4">
        <Field label="What is wrong?" htmlFor="report_reason">
          <SelectInput
            id="report_reason"
            value={reportReason}
            onChange={event => setReportReason(event.target.value)}
          >
            {REPORT_REASONS.map(reason => (
              <option key={reason.value} value={reason.value}>
                {reason.label}
              </option>
            ))}
          </SelectInput>
        </Field>
        <Field label="Anything to add? (optional)" htmlFor="report_details">
          <TextArea
            id="report_details"
            rows={3}
            maxLength={500}
            value={reportDetails}
            onChange={event => setReportDetails(event.target.value)}
          />
        </Field>
        <p className="text-xs text-gray-ink">
          Reports are reviewed by our team. Admins see that a report exists — never your messages.
        </p>
        <Button type="button" disabled={report.isPending} onClick={() => report.mutate()}>
          {report.isPending ? 'Submitting…' : 'Submit report'}
        </Button>
      </div>
    </Modal>
  );
}
