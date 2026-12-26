import { workJson } from "@/lib/domain/phone-api";
import { popularChart } from "@/lib/domain/works";
import { forMember } from "@/lib/phone-route";

/** The most-logged works, over the shortest stretch of time that ranks any. */
export const GET = forMember(async () => {
  const { label, works } = await popularChart(30);
  return {
    label,
    works: works.map((work) => ({ ...workJson(work), average: work.avg_rating, loggers: work.logger_count })),
  };
});
