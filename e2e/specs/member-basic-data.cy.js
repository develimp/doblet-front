const apiUrl = Cypress.expose('apiUrl')

let token
let tony
let morgan
let pepper
let pepperFamilyId
let restorePepper = false

const authHeaders = () => ({ Authorization: `Bearer ${token}` })

const expectCategory = (memberId, categoryFk) => {
  cy.request({
    url: `${apiUrl}/members/${memberId}`,
    headers: authHeaders(),
  })
    .its('body.categoryFk')
    .should('eq', categoryFk)
}

const expectFee = (memberId, fee) => {
  cy.request({
    url: `${apiUrl}/balances/${memberId}`,
    headers: authHeaders(),
  })
    .its('body.feeAssigned')
    .then((feeAssigned) => expect(feeAssigned).to.be.closeTo(fee, 0.01))
}

const expectDiscount = (familyId, discount) => {
  cy.request({
    url: `${apiUrl}/families/${familyId}`,
    headers: authHeaders(),
  })
    .its('body.discount')
    .should('eq', discount)
}

// Selecting an option in a q-select is a two-step interaction: open the
// menu, then click the option by its visible label. The menu is addressed
// through the input's `aria-controls` so a still-closing menu from another
// select can never be matched by mistake.
const pickOption = (inputSelector, label) => {
  cy.get(inputSelector).click()
  cy.get(inputSelector)
    .invoke('attr', 'aria-controls')
    .then((menuId) => {
      cy.get(`[id="${menuId}"]`).should('be.visible')
      cy.contains(`[id="${menuId}"] .q-item`, label).should('be.visible').click()
    })
}

const selectMember = (label) => {
  pickOption('input[aria-label="Membre"]', label)
}

describe('Member Basic Data', () => {
  before(() => {
    cy.env(['userEmail', 'userPassword']).then((env) => {
      cy.request('POST', `${apiUrl}/login`, {
        email: env.userEmail,
        password: env.userPassword,
      }).then((response) => {
        token = response.body.token

        cy.request({
          url: `${apiUrl}/members`,
          headers: authHeaders(),
        }).then((membersResponse) => {
          const members = membersResponse.body
          tony = members.find((member) => member.name === 'Tony' && member.surname === 'Stark')
          morgan = members.find((member) => member.name === 'Morgan' && member.surname === 'Stark')
          pepper = members.find((member) => member.name === 'Pepper' && member.surname === 'Potts')
          expect(tony, 'seed member Tony Stark').to.exist
          expect(morgan, 'seed member Morgan Stark').to.exist
          expect(pepper, 'seed member Pepper Potts').to.exist

          const pepperFamilyMembers = members.filter(
            (member) => member.familyFk === pepper.familyFk,
          )

          if (pepperFamilyMembers.length <= 1) {
            pepperFamilyId = pepper.familyFk
            return
          }

          // Recover from an interrupted run: Pepper must start alone in her
          // own family so her fee has no family discount.
          cy.request({
            method: 'POST',
            url: `${apiUrl}/families`,
            headers: authHeaders(),
            body: { discount: 0 },
          }).then((familyResponse) => {
            pepperFamilyId = familyResponse.body.id
            cy.request({
              method: 'PATCH',
              url: `${apiUrl}/members/${pepper.id}`,
              headers: authHeaders(),
              body: { familyFk: pepperFamilyId },
            })
          })
        })
      })
    })
  })

  beforeEach(() => {
    restorePepper = false
    // A wide viewport keeps the layout drawers from overlaying the page.
    cy.viewport(1280, 800)
    cy.intercept('GET', '**/members*').as('getMembers')
    cy.login()
    cy.visit('/#/member/basicData')
    cy.wait('@getMembers')
  })

  afterEach(() => {
    // Tests that edit the member must leave the seed data untouched.
    if (!tony) return

    cy.request({
      method: 'PATCH',
      url: `${apiUrl}/members/${tony.id}`,
      headers: authHeaders(),
      body: {
        name: tony.name,
        surname: tony.surname,
        dni: tony.dni,
        address: tony.address,
        phoneNumber: tony.phoneNumber,
        email: tony.email,
        isRegistered: tony.isRegistered,
      },
    })

    if (!restorePepper || !pepper) return

    // If Pepper ended up alone in a brand new family created by
    // leave-family, delete that family after moving her back.
    cy.request({
      url: `${apiUrl}/members`,
      headers: authHeaders(),
    }).then((membersResponse) => {
      const members = membersResponse.body
      const currentFamilyFk = members.find((member) => member.id === pepper.id).familyFk
      const familySize = members.filter((member) => member.familyFk === currentFamilyFk).length
      const emptyFamilyFk =
        currentFamilyFk !== pepperFamilyId && familySize === 1 ? currentFamilyFk : null

      cy.request({
        method: 'PATCH',
        url: `${apiUrl}/members/${pepper.id}`,
        headers: authHeaders(),
        body: {
          birthdate: pepper.birthdate,
          familyFk: pepperFamilyId,
          isRegistered: pepper.isRegistered,
        },
      })

      if (!emptyFamilyFk) return

      cy.request({
        method: 'DELETE',
        url: `${apiUrl}/families/${emptyFamilyFk}`,
        headers: authHeaders(),
        failOnStatusCode: false,
      })
    })
  })

  it('shows the member selector and the new member button', () => {
    cy.get('input[aria-label="Membre"]').should('be.visible')
    cy.contains('button', 'Alta nova').should('be.visible')
    cy.contains('Dades bàsiques del membre').should('not.exist')
  })

  it('keeps the family selector disabled until a member is selected', () => {
    cy.get('input[aria-label="Familiar"]').should('be.disabled')

    selectMember('Tony Stark')

    cy.get('input[aria-label="Familiar"]').should('not.be.disabled')
  })

  it('loads the selected member basic data into the form', () => {
    selectMember('Tony Stark')

    cy.contains('Dades bàsiques del membre').should('be.visible')
    cy.get('input[aria-label="Nom"]').should('have.value', 'Tony')
    cy.get('input[aria-label="Cognoms"]').should('have.value', 'Stark')
    cy.get('input[aria-label="Data de naixement"]').should('have.value', '1970-05-29')
    cy.get('input[aria-label="Dni"]').should('have.value', '12345678A')
    cy.get('input[aria-label="Adreça"]').should(
      'have.value',
      'Star Tower, 10880 Malibu Point, Malibu, CA 90265',
    )
    cy.get('input[aria-label="Telèfon"]').should('have.value', '600111222')
    cy.get('input[aria-label="Email"]').should('have.value', 'tony.stark@example.com')
  })

  it('shows the member as active and offers to deregister them', () => {
    selectMember('Tony Stark')

    cy.contains('.q-chip', 'Membre actiu').should('be.visible')
    cy.contains('button', 'Donar de baixa').should('be.visible')
    cy.contains('button', "Donar d'alta").should('not.exist')
  })

  it('lists the other members of the same family in the family selector', () => {
    selectMember('Tony Stark')

    cy.get('input[aria-label="Familiar"]').click()
    cy.get('input[aria-label="Familiar"]')
      .invoke('attr', 'aria-controls')
      .then((menuId) => {
        cy.contains(`[id="${menuId}"] .q-item`, 'Morgan Stark').should('be.visible')
      })
  })

  it('selects the member chosen in the family selector', () => {
    selectMember('Tony Stark')

    pickOption('input[aria-label="Familiar"]', 'Morgan Stark')

    cy.get('input[aria-label="Nom"]').should('have.value', 'Morgan')
    cy.get('input[aria-label="Cognoms"]').should('have.value', 'Stark')
    cy.get('input[aria-label="Data de naixement"]').should('have.value', '2019-05-29')
  })

  it('updates the selected member data', () => {
    cy.intercept('PATCH', '**/members/*').as('updateMember')

    selectMember('Tony Stark')

    cy.get('input[aria-label="Nom"]').clear().type('Anthony')
    cy.get('input[aria-label="Telèfon"]').clear().type('600999888')
    cy.contains('button', 'Actualitzar').click()

    cy.wait('@updateMember')
    cy.contains('Dades actualitzades correctament').should('be.visible')
    cy.get('input[aria-label="Nom"]').should('have.value', 'Anthony')
    cy.get('input[aria-label="Telèfon"]').should('have.value', '600999888')
  })

  it('deregisters and registers the selected member', () => {
    cy.intercept('PATCH', '**/members/*').as('updateRegistration')

    selectMember('Tony Stark')

    cy.contains('button', 'Donar de baixa').click()
    cy.wait('@updateRegistration')
    cy.contains('Membre donat de baixa').should('be.visible')
    cy.contains('.q-chip', 'Membre inactiu').should('be.visible')
    cy.contains('button', "Donar d'alta").should('be.visible')

    cy.contains('button', "Donar d'alta").click()
    cy.wait('@updateRegistration')
    cy.contains("Membre donat d'alta").should('be.visible')
    cy.contains('.q-chip', 'Membre actiu').should('be.visible')
    cy.contains('button', 'Donar de baixa').should('be.visible')
  })

  it('opens the new member dialog and validates its required fields', () => {
    cy.contains('button', 'Alta nova').click()

    cy.contains('.q-dialog', 'Alta nova').should('be.visible')
    cy.contains('.q-dialog button', 'Guardar').should('be.disabled')

    cy.get('.q-dialog input[aria-label="Nom"]').type('Nova')
    cy.get('.q-dialog input[aria-label="Cognoms"]').type('Persona')
    pickOption('.q-dialog input[aria-label="Selecciona un membre de la família"]', 'Tony Stark')

    // The birthdate is still required.
    cy.contains('.q-dialog button', 'Guardar').should('be.disabled')

    cy.get('.q-dialog input[aria-label="Data de naixement"]').click()
    cy.get('.q-date__calendar-item--in').contains('15').click()

    cy.contains('.q-dialog button', 'Guardar').should('not.be.disabled')

    cy.contains('.q-dialog button', 'Cancel·lar').click()
    cy.get('.q-dialog').should('not.exist')
  })

  it('opens the family change dialog with the current family members', () => {
    selectMember('Tony Stark')

    cy.contains('button', 'Canviar familia').click()

    cy.contains('.q-dialog', 'Canviar família').should('be.visible')
    cy.contains('.q-dialog', 'Membres actuals de la família').should('be.visible')
    cy.contains('.q-dialog', 'Morgan Stark').should('be.visible')

    cy.get('.q-dialog input[aria-label="Selecciona un membre de la família nova"]').click()
    cy.get('.q-dialog input[aria-label="Selecciona un membre de la família nova"]')
      .invoke('attr', 'aria-controls')
      .then((menuId) => {
        cy.contains(`[id="${menuId}"] .q-item`, 'Familia nova').should('be.visible')
      })

    cy.get('body').type('{esc}')
    cy.contains('.q-dialog button', 'Cancel·lar').click()
    cy.get('.q-dialog').should('not.exist')
  })

  it('applies the 5% family discount when Pepper moves into and out of the family', () => {
    restorePepper = true

    // Tony and Morgan are two members: no discount.
    expectDiscount(tony.familyFk, 0)
    expectFee(tony.id, 535)
    expectFee(morgan.id, 140)
    expectFee(pepper.id, 535)

    // Move Pepper into the Stark family through the UI.
    selectMember('Pepper Potts')
    cy.contains('button', 'Canviar familia').click()
    pickOption(
      '.q-dialog input[aria-label="Selecciona un membre de la família nova"]',
      'Tony Stark',
    )

    cy.intercept('PATCH', '**/members/*').as('joinFamily')
    cy.contains('.q-dialog button', 'Canviar').click()
    cy.wait('@joinFamily')
    cy.contains('Familia canviada correctament').should('be.visible')

    cy.request({
      url: `${apiUrl}/members/${pepper.id}`,
      headers: authHeaders(),
    })
      .its('body.familyFk')
      .should('eq', tony.familyFk)

    // Three registered members trigger the 5% family discount for everyone.
    expectDiscount(tony.familyFk, 5)
    expectFee(tony.id, 508.25)
    expectFee(morgan.id, 133)
    expectFee(pepper.id, 508.25)

    // Move Pepper out to a new family. The old family drops back to two
    // members and loses the discount.
    cy.contains('button', 'Canviar familia').click()
    pickOption(
      '.q-dialog input[aria-label="Selecciona un membre de la família nova"]',
      'Familia nova',
    )

    cy.intercept('POST', '**/members/*/leave-family').as('leaveFamily')
    cy.contains('.q-dialog button', 'Canviar').click()
    cy.wait('@leaveFamily')
    cy.contains('Ha eixit de la família').should('be.visible')

    cy.request({
      url: `${apiUrl}/members/${pepper.id}`,
      headers: authHeaders(),
    })
      .its('body.familyFk')
      .should('not.eq', tony.familyFk)

    expectDiscount(tony.familyFk, 0)
    expectFee(tony.id, 535)
    expectFee(morgan.id, 140)
    expectFee(pepper.id, 535)
  })

  it('changes the category and fee when the birthdate changes', () => {
    restorePepper = true

    expectCategory(pepper.id, 1)
    expectFee(pepper.id, 535)

    selectMember('Pepper Potts')

    cy.intercept('PATCH', '**/members/*').as('updateBirthdate')
    cy.get('input[aria-label="Data de naixement"]').click()
    // The date picker opens on the current month; day 15 makes the member
    // younger than 5 for the current falla year, so the category becomes "bebe".
    cy.get('.q-date__calendar-item--in').contains('15').click()
    cy.contains('button', 'Actualitzar').click()

    cy.wait('@updateBirthdate')
    cy.contains('Dades actualitzades correctament').should('be.visible')

    expectCategory(pepper.id, 5)
    expectFee(pepper.id, 50)
    cy.get('input[aria-label="Data de naixement"]')
      .invoke('val')
      .should('match', /^\d{4}-\d{2}-15$/)
  })
})
