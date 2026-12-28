import Link from "next/link";
import { Section } from "@/components/data/Section";
import { Table, Td, Th } from "@/components/data/Table";
import { type DepartmentRow, loadDepartmentTeam } from "@/components/home/data";
import { LastUpdate, Late } from "@/components/home/DepartmentTable";
import { requireMe } from "@/lib/auth/require-me";
import { roleLabel } from "@/lib/enums";

/** The people of one department with their brands, work and last update (P:1474), its lead first. */
export async function Team({
  department,
  now,
}: {
  department: DepartmentRow;
  now: Date;
}) {
  await requireMe();
  const people = await loadDepartmentTeam(department.id);
  return (
    <Section
      id={`team-${department.code}`}
      title={`${department.name} team`}
      card={!people?.length}
    >
      {!people ? (
        <p className="text-muted-foreground text-sm">
          The team could not be loaded. Try again in a moment.
        </p>
      ) : people.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Nobody is in this department yet.
        </p>
      ) : (
        <>
          <Table label={`People of ${department.name}`} stack>
            <thead>
              <tr>
                <Th>Person</Th>
                <Th>Role</Th>
                <Th num>Brands</Th>
                <Th num>Open</Th>
                <Th num>Overdue</Th>
                <Th>Last update</Th>
              </tr>
            </thead>
            <tbody>
              {people.map((person) => (
                <tr key={person.person_id} data-person={person.person_id}>
                  <Td l="Person">
                    <Link
                      href={`/people/${person.person_id}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {person.name}
                    </Link>
                    {person.designation ? (
                      <span className="text-muted-foreground block text-[13px]">
                        {person.designation}
                      </span>
                    ) : null}
                  </Td>
                  <Td l="Role">{roleLabel(person.role)}</Td>
                  <Td l="Brands" num>
                    {person.brands}
                  </Td>
                  <Td l="Open" num>
                    {person.open}
                    {person.reads_work ? null : "*"}
                  </Td>
                  <Td l="Overdue" num>
                    <Late n={person.overdue} />
                    {person.reads_work ? null : "*"}
                  </Td>
                  <Td l="Last update">
                    <LastUpdate
                      state={person.update_state}
                      last={person.last_update}
                      now={now}
                    />
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          {people.some((person) => !person.reads_work) ? (
            <p className="text-muted-foreground text-[13px]">
              * Only the tasks you can open: this person reports to somebody
              else.
            </p>
          ) : null}
        </>
      )}
    </Section>
  );
}
